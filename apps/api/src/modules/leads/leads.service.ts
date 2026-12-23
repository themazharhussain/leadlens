import { Injectable } from "@nestjs/common";
import { BUSINESS_STATUS_LABELS, type BusinessListQuery, type CrawlSummary, LEAD_PRIORITY_LABELS, type LeadRow, SERVICE_LABELS, type TechCategory } from "@leadlens/shared";
import { toCsv } from "../../common/csv.js";
import { PrismaService } from "../../common/prisma.service.js";
import { toBusinessSummary } from "../../common/serializers.js";
import { BusinessesService } from "../businesses/businesses.service.js";

const SEVERITY = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 } as const;
const PRIORITY = { HIGH: 3, MEDIUM: 2, LOW: 1 } as const;

@Injectable()
export class LeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly businesses: BusinessesService,
  ) {}

  /** Main problem and recommended service for each business, from its latest analysis. */
  private async enrich(analysisIds: string[]) {
    const [issues, opportunities, analyses] = await Promise.all([
      this.prisma.websiteIssue.findMany({ where: { analysisId: { in: analysisIds } }, select: { analysisId: true, title: true, severity: true, confidence: true } }),
      this.prisma.opportunity.findMany({ where: { analysisId: { in: analysisIds } }, select: { analysisId: true, service: true, priority: true, confidence: true } }),
      this.prisma.websiteAnalysis.findMany({ where: { id: { in: analysisIds } }, select: { id: true, completedAt: true, createdAt: true, crawlSummary: true } }),
    ]);
    const map = new Map<string, { mainProblem: string | null; recommendedService: LeadRow["recommendedService"]; analysisDate: string | null; builtWith: string[] }>();
    for (const id of analysisIds) {
      const topIssue = issues.filter((i) => i.analysisId === id).sort((a, b) => SEVERITY[b.severity] - SEVERITY[a.severity] || b.confidence - a.confidence)[0];
      const topOpp = opportunities.filter((o) => o.analysisId === id).sort((a, b) => PRIORITY[b.priority] - PRIORITY[a.priority] || b.confidence - a.confidence)[0];
      const a = analyses.find((x) => x.id === id);
      map.set(id, {
        mainProblem: topIssue?.title ?? null,
        recommendedService: topOpp?.service ?? null,
        analysisDate: (a?.completedAt ?? a?.createdAt)?.toISOString() ?? null,
        builtWith: builtWith(a?.crawlSummary as CrawlSummary | null | undefined),
      });
    }
    return map;
  }

  async list(q: BusinessListQuery) {
    const page = await this.businesses.list(q);
    const ids = page.items.map((b) => b.latestAnalysisId).filter((x): x is string => !!x);
    const extra = await this.enrich(ids);
    const items: LeadRow[] = page.items.map((b) => ({
      ...b,
      ...(extra.get(b.latestAnalysisId ?? "") ?? { mainProblem: null, recommendedService: null, analysisDate: null, builtWith: [] }),
    }));
    return { ...page, items };
  }

  async exportCsv(q: BusinessListQuery) {
    const all = await this.prisma.business.findMany({
      where: this.businesses.buildWhere(q),
      orderBy: { leadScore: { sort: "desc", nulls: "last" } },
      take: 10000,
      include: { sources: { select: { source: true } } },
    });
    const extra = await this.enrich(all.map((b) => b.latestAnalysisId).filter((x): x is string => !!x));
    // Readable labels in the spreadsheet instead of enum values.
    const rows = all.map((b) => {
      const row = { ...toBusinessSummary(b), ...(extra.get(b.latestAnalysisId ?? "") ?? {}) };
      return {
        ...row,
        leadPriority: row.leadPriority ? LEAD_PRIORITY_LABELS[row.leadPriority] : null,
        recommendedService: row.recommendedService ? SERVICE_LABELS[row.recommendedService] : null,
        status: BUSINESS_STATUS_LABELS[row.status],
        builtWith: ("builtWith" in row ? row.builtWith : undefined)?.join(", ") ?? "",
      };
    });
    return toCsv(rows, [
      { key: "name", header: "business" },
      { key: "websiteUrl", header: "website" },
      { key: "city", header: "city" },
      { key: "country", header: "country" },
      { key: "industry", header: "industry" },
      { key: "leadScore", header: "lead score" },
      { key: "leadPriority", header: "priority" },
      { key: "mainProblem", header: "main problem" },
      { key: "recommendedService", header: "recommended service" },
      { key: "builtWith", header: "built with" },
      { key: "email", header: "email" },
      { key: "phone", header: "phone" },
      { key: "analysisDate", header: "analysed" },
      { key: "status", header: "status" },
    ]);
  }
}

const MAIN_TECH: TechCategory[] = ["CMS", "SITE_BUILDER", "ECOMMERCE", "FRONTEND_FRAMEWORK", "BACKEND"];

/** The headline technologies (platform, frameworks, backend) from an analysis, for lists and exports. */
function builtWith(summary: CrawlSummary | null | undefined): string[] {
  if (!summary) return [];
  if (!summary.techStack) return summary.technologies ?? [];
  return summary.techStack.filter((t) => MAIN_TECH.includes(t.category)).map((t) => (t.version ? `${t.name} ${t.version}` : t.name));
}
