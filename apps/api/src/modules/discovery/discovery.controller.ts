import { Body, Controller, Get, Param, Post } from "@nestjs/common";
import { type DiscoverySearch, discoveryImportSchema, discoverySearchSchema } from "@leadlens/shared";
import type { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import { DiscoveryService } from "./discovery.service.js";

@Controller("discovery")
export class DiscoveryController {
  constructor(private readonly discovery: DiscoveryService) {}

  @Get("providers")
  providers() {
    return this.discovery.list();
  }

  @Post("search")
  search(@Body(new ZodPipe(discoverySearchSchema)) body: DiscoverySearch) {
    return this.discovery.search(body);
  }

  @Post("import")
  import(@Body(new ZodPipe(discoveryImportSchema)) body: z.output<typeof discoveryImportSchema>) {
    return this.discovery.import(body.provider, body.businesses, body.enrich, body.query);
  }

  @Post("google-places/refresh/:businessId")
  refreshFromGoogle(@Param("businessId") businessId: string) {
    return this.discovery.refreshFromGoogle(businessId);
  }
}
