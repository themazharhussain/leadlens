import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { JOB_STATUSES, type JobRecord, type JobStatus, type QueueState } from "@leadlens/shared";
import { randomUUID } from "node:crypto";
import { ActivityService } from "../../common/activity.service.js";
import { PrismaService } from "../../common/prisma.service.js";
import type { AnalysisJob, BusinessStatus, Prisma } from "../../generated/prisma/client.js";
import { SettingsService } from "../settings/settings.service.js";

/** A heartbeat older than this means the worker that held the job is gone. */
export const STALE_AFTER_MS = 60_000;
const ACTIVE: JobStatus[] = ["PENDING", "RUNNING", "PAUSED"];

type JobWithBusiness = AnalysisJob & { business: { name: string } | null };

export function toJobRecord(j: JobWithBusiness): JobRecord {
  return {
    id: j.id,
    type: j.type,
    status: j.status,
    businessId: j.businessId,
    businessName: j.business?.name ?? null,
    analysisId: j.analysisId,
    step: j.step,
    progress: j.progress,
    progressMessage: j.progressMessage,
    attempts: j.attempts,
    maxAttempts: j.maxAttempts,
    error: j.error,
    startedAt: j.startedAt?.toISOString() ?? null,
    finishedAt: j.finishedAt?.toISOString() ?? null,
    createdAt: j.createdAt.toISOString(),
  };
}

/**
 * Persistent job queue in PostgreSQL. Jobs are claimed with FOR UPDATE SKIP LOCKED, so a job
 * can never be processed twice at once, and they carry a heartbeat so a crashed or restarted
 * API puts unfinished work back in the queue.
 */
@Injectable()
export class JobsService {
  readonly workerId = `worker-${process.pid}-${randomUUID().slice(0, 8)}`;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    private readonly activity: ActivityService,
  ) {}

  async enqueueAnalyses(businessIds: string[]) {
    const unique = [...new Set(businessIds)];
    const businesses = await this.prisma.business.findMany({ where: { id: { in: unique } }, select: { id: true, name: true } });
    const active = await this.prisma.analysisJob.findMany({
      where: { businessId: { in: unique }, status: { in: ACTIVE } },
      select: { businessId: true },
    });
    const busy = new Set(active.map((a) => a.businessId));
    const queued: string[] = [];
    const skipped: { businessId: string; reason: string }[] = [];
    for (const id of unique) {
      const business = businesses.find((b) => b.id === id);
      if (!business) skipped.push({ businessId: id, reason: "Business not found" });
      else if (busy.has(id)) skipped.push({ businessId: id, reason: "Already queued or running" });
      else {
        const job = await this.prisma.analysisJob.create({ data: { type: "WEBSITE_ANALYSIS", businessId: id, progressMessage: "Waiting in queue" } });
        await this.prisma.business.update({ where: { id }, data: { status: "PENDING_ANALYSIS" } });
        queued.push(job.id);
      }
    }
    if (queued.length) await this.activity.log("analysis.queued", `Queued ${queued.length} website analysis job${queued.length > 1 ? "s" : ""}`);
    return { queued: queued.length, jobIds: queued, skipped };
  }

  async list(status: JobStatus[] | undefined, page: number, pageSize: number) {
    const where: Prisma.AnalysisJobWhereInput = status?.length ? { status: { in: status } } : {};
    const [items, total] = await Promise.all([
      this.prisma.analysisJob.findMany({
        where,
        include: { business: { select: { name: true } } },
        orderBy: [{ createdAt: "desc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.analysisJob.count({ where }),
    ]);
    return { items: items.map(toJobRecord), total, page, pageSize, pageCount: Math.max(1, Math.ceil(total / pageSize)) };
  }

  async get(id: string) {
    const job = await this.prisma.analysisJob.findUnique({ where: { id }, include: { business: { select: { name: true } } } });
    if (!job) throw new NotFoundException("Job not found");
    return toJobRecord(job);
  }

  async queueState(): Promise<QueueState> {
    const [paused, groups, running] = await Promise.all([
      this.settings.isQueuePaused(),
      this.prisma.analysisJob.groupBy({ by: ["status"], _count: { _all: true } }),
      this.prisma.analysisJob.findFirst({ where: { status: "RUNNING" }, include: { business: { select: { name: true } } }, orderBy: { startedAt: "desc" } }),
    ]);
    const counts = Object.fromEntries(JOB_STATUSES.map((s) => [s, 0])) as Record<JobStatus, number>;
    for (const g of groups) counts[g.status] = g._count._all;
    return { paused, workerId: this.workerId, running: running ? toJobRecord(running) : null, counts };
  }

  async setQueuePaused(paused: boolean) {
    await this.settings.setQueuePaused(paused);
    await this.activity.log(paused ? "queue.paused" : "queue.resumed", paused ? "Job queue paused" : "Job queue resumed");
    return this.queueState();
  }

  /** Moves a job between states, enforcing which transitions are allowed. */
  private async transition(id: string, from: JobStatus[], data: Prisma.AnalysisJobUpdateManyMutationInput, verb: string) {
    const res = await this.prisma.analysisJob.updateMany({ where: { id, status: { in: from } }, data });
    if (res.count === 0) {
      const job = await this.prisma.analysisJob.findUnique({ where: { id } });
      if (!job) throw new NotFoundException("Job not found");
      throw new BadRequestException(`Cannot ${verb} a job that is ${job.status.toLowerCase()}`);
    }
    return this.get(id);
  }

  pause(id: string) {
    return this.transition(id, ["PENDING", "RUNNING"], { status: "PAUSED", progressMessage: "Paused" }, "pause");
  }

  resume(id: string) {
    return this.transition(id, ["PAUSED"], { status: "PENDING", lockedBy: null, progressMessage: "Waiting in queue" }, "resume");
  }

  async cancel(id: string) {
    const job = await this.transition(id, ["PENDING", "RUNNING", "PAUSED"], { status: "CANCELLED", finishedAt: new Date(), progressMessage: "Cancelled" }, "cancel");
    // A running job notices at its next checkpoint; idle ones are cleaned up here.
    const fresh = await this.prisma.analysisJob.findUnique({ where: { id } });
    if (fresh && fresh.lockedBy === null) await this.finaliseStopped(fresh, "CANCELLED");
    return job;
  }

  /** Re-queues a failed or cancelled job as a fresh analysis. */
  async retry(id: string) {
    const job = await this.transition(
      id,
      ["FAILED", "CANCELLED"],
      { status: "PENDING", attempts: 0, error: null, step: null, progress: 0, lockedBy: null, heartbeatAt: null, finishedAt: null, progressMessage: "Waiting in queue" },
      "retry",
    );
    await this.prisma.analysisJob.update({ where: { id }, data: { analysisId: null } });
    if (job.businessId) await this.prisma.business.update({ where: { id: job.businessId }, data: { status: "PENDING_ANALYSIS" } });
    return this.get(id);
  }

  async remove(id: string) {
    const job = await this.prisma.analysisJob.findUnique({ where: { id } });
    if (!job) throw new NotFoundException("Job not found");
    if (job.status === "RUNNING" || job.status === "PENDING" || job.status === "PAUSED") throw new BadRequestException("Cancel the job before deleting it");
    await this.prisma.analysisJob.delete({ where: { id } });
    return { deleted: true };
  }

  async clearFinished() {
    const res = await this.prisma.analysisJob.deleteMany({ where: { status: { in: ["COMPLETED", "CANCELLED"] } } });
    return { deleted: res.count };
  }

  // ------------------------------------------------------------------ worker side

  /** Atomically claims the oldest pending job for this worker. */
  async claimNext(): Promise<AnalysisJob | null> {
    const rows = await this.prisma.$queryRaw<{ id: string }[]>`
      UPDATE "AnalysisJob"
         SET status = 'RUNNING', "lockedBy" = ${this.workerId}, "heartbeatAt" = now(),
             "startedAt" = COALESCE("startedAt", now()), attempts = attempts + 1, "updatedAt" = now(),
             "progressMessage" = 'Starting'
       WHERE id = (
         SELECT id FROM "AnalysisJob"
          WHERE status = 'PENDING'
          ORDER BY "createdAt" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1)
      RETURNING id`;
    if (!rows.length) return null;
    return this.prisma.analysisJob.findUnique({ where: { id: rows[0].id } });
  }

  async heartbeat(id: string) {
    await this.prisma.analysisJob.updateMany({ where: { id, lockedBy: this.workerId, status: "RUNNING" }, data: { heartbeatAt: new Date() } });
  }

  async progress(id: string, progress: number, message: string, step?: string) {
    await this.prisma.analysisJob.updateMany({
      where: { id, lockedBy: this.workerId },
      data: { progress: Math.max(0, Math.min(100, Math.round(progress))), progressMessage: message.slice(0, 300), heartbeatAt: new Date(), ...(step ? { step } : {}) },
    });
  }

  /** Current control state of a job, read at checkpoints. */
  async controlState(id: string) {
    return this.prisma.analysisJob.findUnique({ where: { id }, select: { status: true, lockedBy: true } });
  }

  async complete(id: string) {
    await this.prisma.analysisJob.updateMany({
      where: { id, lockedBy: this.workerId, status: "RUNNING" },
      data: { status: "COMPLETED", progress: 100, progressMessage: "Done", finishedAt: new Date(), lockedBy: null, error: null },
    });
  }

  async fail(job: AnalysisJob, message: string) {
    await this.prisma.analysisJob.updateMany({
      where: { id: job.id, lockedBy: this.workerId },
      data: { status: "FAILED", error: message.slice(0, 2000), progressMessage: "Failed", finishedAt: new Date(), lockedBy: null },
    });
    await this.finaliseStopped(job, "FAILED", message);
  }

  /** Releases a job the worker stopped on request (pause or cancel). */
  async release(job: AnalysisJob, status: "PAUSED" | "CANCELLED") {
    await this.prisma.analysisJob.updateMany({ where: { id: job.id, lockedBy: this.workerId }, data: { lockedBy: null } });
    if (status === "CANCELLED") await this.finaliseStopped(job, "CANCELLED");
    else if (job.businessId) await this.prisma.business.updateMany({ where: { id: job.businessId, status: "ANALYSING" }, data: { status: "PENDING_ANALYSIS" } });
  }

  /**
   * Restart recovery: RUNNING jobs whose heartbeat is stale (their worker died) go back to
   * PENDING and resume from their last completed step, or fail after too many attempts.
   */
  async recoverStale(now = new Date()) {
    const cutoff = new Date(now.getTime() - STALE_AFTER_MS);
    const stale = await this.prisma.analysisJob.findMany({
      where: { status: "RUNNING", OR: [{ heartbeatAt: null }, { heartbeatAt: { lt: cutoff } }] },
    });
    let requeued = 0;
    let failed = 0;
    for (const job of stale) {
      if (job.attempts >= job.maxAttempts) {
        await this.prisma.analysisJob.update({
          where: { id: job.id },
          data: { status: "FAILED", lockedBy: null, finishedAt: now, error: `Interrupted ${job.attempts} times (the API stopped while it was running)`, progressMessage: "Failed" },
        });
        await this.finaliseStopped(job, "FAILED", "Interrupted too many times");
        failed++;
      } else {
        await this.prisma.analysisJob.update({
          where: { id: job.id },
          data: { status: "PENDING", lockedBy: null, heartbeatAt: null, progressMessage: `Recovered after restart; resuming${job.step ? ` after "${job.step}"` : ""}` },
        });
        requeued++;
      }
    }
    if (requeued || failed) {
      await this.activity.log("queue.recovered", `Recovered ${requeued} interrupted job${requeued === 1 ? "" : "s"}${failed ? `, ${failed} failed after repeated interruptions` : ""}`);
    }
    return { requeued, failed };
  }

  /** Puts the analysis and business back in a sensible state when a job stops early. */
  async finaliseStopped(job: Pick<AnalysisJob, "businessId" | "analysisId">, outcome: "FAILED" | "CANCELLED", message?: string) {
    if (job.analysisId) {
      await this.prisma.websiteAnalysis.updateMany({
        where: { id: job.analysisId, status: { notIn: ["COMPLETED"] } },
        data: { status: outcome, error: outcome === "FAILED" ? (message ?? "Failed").slice(0, 2000) : "Cancelled", completedAt: new Date() },
      });
    }
    if (job.businessId) {
      const business = await this.prisma.business.findUnique({ where: { id: job.businessId }, select: { status: true, leadPriority: true } });
      if (business && ["ANALYSING", "PENDING_ANALYSIS"].includes(business.status)) {
        const status: BusinessStatus = business.leadPriority ? (business.leadPriority === "NOT_QUALIFIED" ? "NOT_QUALIFIED" : "QUALIFIED") : "NEW";
        await this.prisma.business.update({ where: { id: job.businessId }, data: { status } });
      }
    }
  }
}
