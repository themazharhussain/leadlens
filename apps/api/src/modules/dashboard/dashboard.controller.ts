import { Controller, Get } from "@nestjs/common";
import { type DashboardStats, LEAD_PRIORITIES } from "@leadlens/shared";
import { PrismaService } from "../../common/prisma.service.js";

@Controller("dashboard")
export class DashboardController {
  constructor(private readonly prisma: PrismaService) {}

  /** Every number here is a live count from the database. */
  @Get()
  async stats(): Promise<DashboardStats> {
    const p = this.prisma;
    const since = new Date(Date.now() - 13 * 86400_000);
    since.setUTCHours(0, 0, 0, 0);
    const [businesses, withWebsite, analysed, pending, failed, latestIds, leadGroups, statusGroups, activity, perDay, usage] = await Promise.all([
      p.business.count(),
      p.business.count({ where: { OR: [{ websiteUrl: { not: null } }, { domain: { not: null } }] } }),
      p.business.count({ where: { lastAnalysedAt: { not: null } } }),
      p.analysisJob.count({ where: { status: { in: ["PENDING", "RUNNING", "PAUSED"] } } }),
      p.websiteAnalysis.count({ where: { status: "FAILED" } }),
      p.business.findMany({ where: { latestAnalysisId: { not: null }, status: { not: "ARCHIVED" } }, select: { latestAnalysisId: true } }),
      p.business.groupBy({ by: ["leadPriority"], where: { leadPriority: { not: null }, status: { not: "ARCHIVED" } }, _count: { _all: true } }),
      p.business.groupBy({ by: ["status"], _count: { _all: true } }),
      p.activityLog.findMany({ orderBy: { createdAt: "desc" }, take: 12 }),
      p.$queryRaw<{ day: Date; status: string; n: bigint }[]>`
        SELECT date_trunc('day', "completedAt") AS day, status::text AS status, count(*) AS n
          FROM "WebsiteAnalysis"
         WHERE "completedAt" >= ${since} AND status IN ('COMPLETED', 'FAILED')
         GROUP BY 1, 2`,
      p.apiUsage.groupBy({ by: ["provider"], _count: { _all: true }, _sum: { inputTokens: true, outputTokens: true } }),
    ]);
    const analysisIds = latestIds.map((l) => l.latestAnalysisId!);
    const [opportunities, byService, byCategory] = await Promise.all([
      p.opportunity.count({ where: { analysisId: { in: analysisIds } } }),
      p.opportunity.groupBy({ by: ["service"], where: { analysisId: { in: analysisIds } }, _count: { _all: true } }),
      p.websiteIssue.groupBy({ by: ["category"], where: { analysisId: { in: analysisIds } }, _count: { _all: true } }),
    ]);

    const leads = Object.fromEntries(LEAD_PRIORITIES.map((k) => [k, 0])) as DashboardStats["leads"];
    for (const g of leadGroups) if (g.leadPriority) leads[g.leadPriority] = g._count._all;

    const days: DashboardStats["analysesPerDay"] = [];
    for (let i = 0; i < 14; i++) {
      const d = new Date(since.getTime() + i * 86400_000).toISOString().slice(0, 10);
      days.push({ date: d, completed: 0, failed: 0 });
    }
    for (const row of perDay) {
      const day = days.find((d) => d.date === new Date(row.day).toISOString().slice(0, 10));
      if (day) day[row.status === "COMPLETED" ? "completed" : "failed"] = Number(row.n);
    }

    return {
      totals: { businesses, withWebsite, withoutWebsite: businesses - withWebsite, analysed, pendingAnalyses: pending, failedAnalyses: failed, opportunities },
      leads,
      statusBreakdown: statusGroups.map((g) => ({ status: g.status, count: g._count._all })),
      opportunitiesByService: byService.map((s) => ({ service: s.service, count: s._count._all })).sort((a, b) => b.count - a.count),
      issuesByCategory: byCategory.map((c) => ({ category: c.category, count: c._count._all })).sort((a, b) => b.count - a.count),
      analysesPerDay: days,
      recentActivity: activity.map((a) => ({ id: a.id, type: a.type, message: a.message, businessId: a.businessId, createdAt: a.createdAt.toISOString() })),
      apiUsage: usage.map((u) => ({ provider: u.provider, calls: u._count._all, inputTokens: u._sum.inputTokens ?? 0, outputTokens: u._sum.outputTokens ?? 0 })),
    };
  }
}
