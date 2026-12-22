import { Body, Controller, Delete, Get, Param, Post, Query } from "@nestjs/common";
import { jobListQuerySchema } from "@leadlens/shared";
import { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import { JobsService } from "./jobs.service.js";

@Controller("jobs")
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get()
  list(@Query(new ZodPipe(jobListQuerySchema)) q: z.output<typeof jobListQuerySchema>) {
    return this.jobs.list(q.status, q.page, q.pageSize);
  }

  @Get("queue")
  queue() {
    return this.jobs.queueState();
  }

  @Post("queue")
  setQueue(@Body(new ZodPipe(z.object({ paused: z.boolean() }))) body: { paused: boolean }) {
    return this.jobs.setQueuePaused(body.paused);
  }

  @Post("clear-finished")
  clear() {
    return this.jobs.clearFinished();
  }

  @Get(":id")
  get(@Param("id") id: string) {
    return this.jobs.get(id);
  }

  @Post(":id/pause")
  pause(@Param("id") id: string) {
    return this.jobs.pause(id);
  }

  @Post(":id/resume")
  resume(@Param("id") id: string) {
    return this.jobs.resume(id);
  }

  @Post(":id/cancel")
  cancel(@Param("id") id: string) {
    return this.jobs.cancel(id);
  }

  @Post(":id/retry")
  retry(@Param("id") id: string) {
    return this.jobs.retry(id);
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.jobs.remove(id);
  }
}
