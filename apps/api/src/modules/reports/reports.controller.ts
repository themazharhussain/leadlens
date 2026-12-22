import { Controller, Get, Param, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import { ReportsService } from "./reports.service.js";

const TYPES = { html: "text/html", md: "text/markdown", json: "application/json" } as const;

@Controller("reports")
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get(":analysisId")
  get(@Param("analysisId") id: string) {
    return this.reports.build(id);
  }

  /** Saves the report under storage/reports and downloads it. */
  @Get(":analysisId/export")
  async export(
    @Param("analysisId") id: string,
    @Query(new ZodPipe(z.object({ format: z.enum(["html", "md", "json"]).default("html") }))) q: { format: "html" | "md" | "json" },
    @Res() res: Response,
  ) {
    const out = await this.reports.export(id, q.format);
    res.setHeader("Content-Type", `${TYPES[q.format]}; charset=utf-8`);
    res.setHeader("Content-Disposition", `attachment; filename="${out.filename}"`);
    res.setHeader("X-Saved-To", out.savedTo);
    res.send(out.body);
  }
}
