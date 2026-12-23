import { Controller, Get, Query } from "@nestjs/common";
import { PRIORITIES, SERVICE_TYPES } from "@leadlens/shared";
import { z } from "zod";
import { PrismaService } from "../../common/prisma.service.js";
import { toOpportunity } from "../../common/serializers.js";
import { ZodPipe } from "../../common/zod.pipe.js";
import type { Prisma } from "../../generated/prisma/client.js";

const querySchema = z.object({
  q: z.string().trim().max(200).optional(),
  service: z.enum(SERVICE_TYPES).optional(),
  priority: z.enum(PRIORITIES).optional(),
  /** Only opportunities from each business's latest analysis (default). */
  latestOnly: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

@Controller("opportunities")
export class OpportunitiesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async list(@Query(new ZodPipe(querySchema)) q: z.output<typeof querySchema>) {
    const where: Prisma.OpportunityWhereInput = {
      ...(q.service ? { service: q.service } : {}),
      ...(q.priority ? { priority: q.priority } : {}),
      business: {
        status: { not: "ARCHIVED" },
        ...(q.q ? { name: { contains: q.q, mode: "insensitive" } } : {}),
      },
    };
    if (q.latestOnly) {
      const latest = await this.prisma.business.findMany({ where: { latestAnalysisId: { not: null } }, select: { latestAnalysisId: true } });
      where.analysisId = { in: latest.map((l) => l.latestAnalysisId!) };
    }
    const [items, total, byService] = await Promise.all([
      this.prisma.opportunity.findMany({
        where,
        include: { business: { select: { id: true, name: true, domain: true, leadScore: true, leadPriority: true } } },
        orderBy: [{ priority: "asc" }, { confidence: "desc" }, { createdAt: "desc" }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      this.prisma.opportunity.count({ where }),
      // Counts ignore the service filter so every service chip stays visible while one is selected.
      this.prisma.opportunity.groupBy({ by: ["service"], where: { ...where, service: undefined }, _count: { _all: true } }),
    ]);
    return {
      items: items.map(toOpportunity),
      total,
      page: q.page,
      pageSize: q.pageSize,
      pageCount: Math.max(1, Math.ceil(total / q.pageSize)),
      byService: byService.map((s) => ({ service: s.service, count: s._count._all })).sort((a, b) => b.count - a.count),
    };
  }
}
