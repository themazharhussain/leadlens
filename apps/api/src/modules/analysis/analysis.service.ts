import { Injectable, NotFoundException } from "@nestjs/common";
import type { AiAssessmentRecord, AnalysisDetail, CrawlSummary } from "@leadlens/shared";
import { PrismaService } from "../../common/prisma.service.js";
import { toAnalysisSummary, toIssue, toLeadScore, toOpportunity, toPage, toScreenshot, toWebsite } from "../../common/serializers.js";
import { StorageService } from "../../common/storage.service.js";
import type { Prisma } from "../../generated/prisma/client.js";

const SEVERITY_ORDER = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 } as const;
const PRIORITY_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;

@Injectable()
export class AnalysisService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
  ) {}

  async list(page: number, pageSize: number, status?: string) {
    const where: Prisma.WebsiteAnalysisWhereInput = status ? { status: status as Prisma.EnumAnalysisStatusFilter["equals"] } : {};
    const [items, total] = await Promise.all([
      this.prisma.websiteAnalysis.findMany({
        where,
        include: { leadScore: true, business: { select: { id: true, name: true, domain: true } }, _count: { select: { issues: true, opportunities: true } } },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.websiteAnalysis.count({ where }),
    ]);
    return {
      items: items.map((a) => ({ ...toAnalysisSummary(a), business: a.business })),
      total,
      page,
      pageSize,
      pageCount: Math.max(1, Math.ceil(total / pageSize)),
    };
  }

  async detail(id: string): Promise<AnalysisDetail> {
    const a = await this.prisma.websiteAnalysis.findUnique({
      where: { id },
      include: {
        website: true,
        pages: { orderBy: [{ depth: "asc" }, { createdAt: "asc" }] },
        screenshots: { orderBy: { createdAt: "asc" } },
        issues: true,
        opportunities: true,
        leadScore: true,
        _count: { select: { issues: true, opportunities: true } },
      },
    });
    if (!a) throw new NotFoundException("Analysis not found");
    const stored = a.aiAssessment as (AiAssessmentRecord & { opportunities?: unknown }) | null;
    return {
      ...toAnalysisSummary(a),
      businessId: a.businessId,
      website: a.website ? toWebsite(a.website) : null,
      crawlSummary: (a.crawlSummary as CrawlSummary | null) ?? null,
      aiAssessment: stored
        ? { summary: stored.summary, design: stored.design, technical: stored.technical, mobile: stored.mobile, functionality: stored.functionality }
        : null,
      pages: a.pages.map(toPage),
      screenshots: a.screenshots.map(toScreenshot),
      issues: a.issues.sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity] || y.confidence - x.confidence).map(toIssue),
      opportunities: a.opportunities.sort((x, y) => PRIORITY_ORDER[x.priority] - PRIORITY_ORDER[y.priority] || y.confidence - x.confidence).map((o) => toOpportunity(o)),
      leadScore: a.leadScore ? toLeadScore(a.leadScore) : null,
    };
  }

  async screenshotFile(id: string) {
    const s = await this.prisma.screenshot.findUnique({ where: { id } });
    if (!s) throw new NotFoundException("Screenshot not found");
    return this.storage.read(s.filePath);
  }

  async remove(id: string) {
    const a = await this.prisma.websiteAnalysis.findUnique({ where: { id }, select: { businessId: true } });
    if (!a) throw new NotFoundException("Analysis not found");
    await this.prisma.websiteAnalysis.delete({ where: { id } });
    await this.storage.removeAnalysisFiles(a.businessId, id);
    // Point the business at its newest remaining score.
    const latest = await this.prisma.leadScore.findFirst({ where: { businessId: a.businessId }, orderBy: { createdAt: "desc" } });
    await this.prisma.business.update({
      where: { id: a.businessId },
      data: { leadScore: latest?.total ?? null, leadPriority: latest?.priority ?? null, latestAnalysisId: latest?.analysisId ?? null },
    });
    return { deleted: true };
  }
}
