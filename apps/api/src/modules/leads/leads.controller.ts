import { Controller, Get, Query, Res } from "@nestjs/common";
import { BUSINESS_SORT_FIELDS, type BusinessListQuery, businessListQuerySchema } from "@leadlens/shared";
import type { Response } from "express";
import { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import { LeadsService } from "./leads.service.js";

const leadsQuerySchema = businessListQuerySchema.extend({
  sort: z.enum(BUSINESS_SORT_FIELDS).default("leadScore"),
  qualifiedOnly: z.enum(["true", "false"]).default("true").transform((v) => v === "true"),
});

@Controller("leads")
export class LeadsController {
  constructor(private readonly leads: LeadsService) {}

  @Get()
  list(@Query(new ZodPipe(leadsQuerySchema)) q: BusinessListQuery) {
    return this.leads.list(q);
  }

  @Get("export.csv")
  async export(@Query(new ZodPipe(leadsQuerySchema)) q: BusinessListQuery, @Res() res: Response) {
    const csv = await this.leads.exportCsv(q);
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="leadlens-leads-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  }
}
