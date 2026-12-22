import { Body, Controller, Delete, Get, Param, Post, Query, Res } from "@nestjs/common";
import { analysisStartSchema } from "@leadlens/shared";
import type { Response } from "express";
import { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import { JobsService } from "../jobs/jobs.service.js";
import { AnalysisService } from "./analysis.service.js";

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(["PENDING", "CRAWLING", "ANALYSING", "COMPLETED", "FAILED", "CANCELLED"]).optional(),
});

@Controller()
export class AnalysisController {
  constructor(
    private readonly analyses: AnalysisService,
    private readonly jobs: JobsService,
  ) {}

  @Get("analyses")
  list(@Query(new ZodPipe(listSchema)) q: z.output<typeof listSchema>) {
    return this.analyses.list(q.page, q.pageSize, q.status);
  }

  /** Queues a website analysis job for each business. */
  @Post("analyses")
  start(@Body(new ZodPipe(analysisStartSchema)) body: { businessIds: string[] }) {
    return this.jobs.enqueueAnalyses(body.businessIds);
  }

  @Get("analyses/:id")
  detail(@Param("id") id: string) {
    return this.analyses.detail(id);
  }

  @Delete("analyses/:id")
  remove(@Param("id") id: string) {
    return this.analyses.remove(id);
  }

  @Get("screenshots/:id")
  async screenshot(@Param("id") id: string, @Res() res: Response) {
    const data = await this.analyses.screenshotFile(id);
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.type("image/jpeg").send(data);
  }
}
