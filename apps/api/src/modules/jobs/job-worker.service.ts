import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { ActivityService } from "../../common/activity.service.js";
import { PrismaService } from "../../common/prisma.service.js";
import type { AnalysisJob } from "../../generated/prisma/client.js";
import { AnalysisPipeline, JobCancelled, JobLost, JobPaused } from "../analysis/analysis-pipeline.service.js";
import { BlockedUrlError } from "../websites/url-guard.js";
import { JobsService } from "./jobs.service.js";

const POLL_MS = 2000;
const HEARTBEAT_MS = 10_000;
const RECOVERY_MS = 30_000;

/**
 * Processes analysis jobs one at a time, in-process. The heavy work (the browser) runs in
 * its own process, so the API stays responsive while a job runs.
 */
@Injectable()
export class JobWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(JobWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  private stopped = false;
  private lastRecovery = 0;
  private current: Promise<void> | null = null;

  constructor(
    private readonly jobs: JobsService,
    private readonly pipeline: AnalysisPipeline,
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  onApplicationBootstrap() {
    if (process.env.LEADLENS_DISABLE_WORKER === "1") return;
    this.start();
  }

  start() {
    this.stopped = false;
    this.timer = setInterval(() => void this.tick(), POLL_MS);
    void this.tick();
  }

  async onApplicationShutdown() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    // A running job keeps its heartbeat-free RUNNING state and is recovered on next start.
    await Promise.race([this.current, new Promise((r) => setTimeout(r, 3000))]);
  }

  /** One scheduling round: recover stale jobs, then run the next pending job if idle. */
  async tick(): Promise<boolean> {
    if (this.busy || this.stopped) return false;
    this.busy = true;
    try {
      if (Date.now() - this.lastRecovery > RECOVERY_MS) {
        this.lastRecovery = Date.now();
        await this.jobs.recoverStale();
      }
      if (await this.jobs.queueState().then((s) => s.paused)) return false;
      const job = await this.jobs.claimNext();
      if (!job) return false;
      this.current = this.process(job);
      await this.current;
      return true;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "ECONNREFUSED" && code !== "ENOTFOUND") this.logger.error(`Worker tick failed: ${(e as Error).message}`);
      return false;
    } finally {
      this.current = null;
      this.busy = false;
    }
  }

  async process(job: AnalysisJob) {
    const business = job.businessId ? await this.prisma.business.findUnique({ where: { id: job.businessId }, select: { name: true } }) : null;
    this.logger.log(`Running job ${job.id} (${business?.name ?? "unknown"})${job.step ? `, resuming after ${job.step}` : ""}`);
    const heartbeat = setInterval(() => void this.jobs.heartbeat(job.id).catch(() => undefined), HEARTBEAT_MS);
    try {
      await this.pipeline.run(job, {
        checkpoint: async () => {
          const state = await this.jobs.controlState(job.id);
          if (!state || state.status === "CANCELLED") throw new JobCancelled();
          if (state.status === "PAUSED") throw new JobPaused();
          if (state.lockedBy !== this.jobs.workerId) throw new JobLost();
        },
        progress: (pct, message, step) => this.jobs.progress(job.id, pct, message, step),
      });
      await this.jobs.complete(job.id);
    } catch (e) {
      const fresh = (await this.prisma.analysisJob.findUnique({ where: { id: job.id } })) ?? job;
      if (e instanceof JobPaused) {
        await this.jobs.release(fresh, "PAUSED");
        this.logger.log(`Job ${job.id} paused`);
      } else if (e instanceof JobCancelled) {
        await this.jobs.release(fresh, "CANCELLED");
        await this.activity.log("analysis.cancelled", `Cancelled analysis of ${business?.name ?? "a business"}`, job.businessId);
      } else if (e instanceof JobLost) {
        this.logger.warn(`Job ${job.id} was taken over by another worker; stopping`);
      } else {
        const message = e instanceof BlockedUrlError ? `Blocked for safety: ${e.message}` : (e as Error).message || "Unknown error";
        this.logger.error(`Job ${job.id} failed: ${message}`);
        await this.jobs.fail(fresh, message);
        await this.activity.log("analysis.failed", `Analysis of ${business?.name ?? "a business"} failed: ${message.slice(0, 200)}`, job.businessId);
      }
    } finally {
      clearInterval(heartbeat);
    }
  }
}
