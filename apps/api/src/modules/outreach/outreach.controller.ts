import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from "@nestjs/common";
import { OUTREACH_STATUSES, outreachGenerateSchema, outreachUpdateSchema } from "@leadlens/shared";
import { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import { OutreachService } from "./outreach.service.js";

const listSchema = z.object({
  businessId: z.string().optional(),
  status: z.enum(OUTREACH_STATUSES).optional(),
  q: z.string().trim().max(200).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

@Controller("outreach")
export class OutreachController {
  constructor(private readonly outreach: OutreachService) {}

  @Get()
  list(@Query(new ZodPipe(listSchema)) q: z.output<typeof listSchema>) {
    return this.outreach.list(q);
  }

  /** Generates a new draft (also used for "regenerate": earlier drafts are kept). */
  @Post("generate")
  generate(@Body(new ZodPipe(outreachGenerateSchema)) body: z.output<typeof outreachGenerateSchema>) {
    return this.outreach.generate(body);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body(new ZodPipe(outreachUpdateSchema)) body: z.output<typeof outreachUpdateSchema>) {
    return this.outreach.update(id, body);
  }

  @Post(":id/contacted")
  contacted(@Param("id") id: string) {
    return this.outreach.markContacted(id);
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.outreach.remove(id);
  }
}
