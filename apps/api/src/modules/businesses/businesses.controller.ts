import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Query, Res } from "@nestjs/common";
import {
  type BusinessCreate,
  type BusinessListQuery,
  businessCreateSchema,
  businessListQuerySchema,
  businessUpdateSchema,
  bulkIdsSchema,
  bulkStatusSchema,
  noteCreateSchema,
} from "@leadlens/shared";
import type { Response } from "express";
import { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import { BusinessesService } from "./businesses.service.js";

const csvImportSchema = z.object({ csv: z.string().min(1, "The file is empty").max(5_000_000, "The file is larger than 5 MB") });

@Controller("businesses")
export class BusinessesController {
  constructor(private readonly businesses: BusinessesService) {}

  @Get()
  list(@Query(new ZodPipe(businessListQuerySchema)) query: BusinessListQuery) {
    return this.businesses.list(query);
  }

  @Get("facets")
  facets() {
    return this.businesses.facets();
  }

  @Get("export.csv")
  @Header("Content-Type", "text/csv; charset=utf-8")
  async export(@Query(new ZodPipe(businessListQuerySchema)) query: BusinessListQuery, @Res() res: Response) {
    const csv = await this.businesses.exportCsv(query);
    res.setHeader("Content-Disposition", `attachment; filename="leadlens-businesses-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send(csv);
  }

  @Post()
  create(@Body(new ZodPipe(businessCreateSchema)) body: BusinessCreate) {
    return this.businesses.createManual(body);
  }

  @Post("import")
  importCsv(@Body(new ZodPipe(csvImportSchema)) body: { csv: string }) {
    return this.businesses.importCsv(body.csv);
  }

  @Post("bulk/delete")
  bulkDelete(@Body(new ZodPipe(bulkIdsSchema)) body: { ids: string[] }) {
    return this.businesses.remove(body.ids);
  }

  @Post("bulk/status")
  bulkStatus(@Body(new ZodPipe(bulkStatusSchema)) body: z.output<typeof bulkStatusSchema>) {
    return this.businesses.bulkStatus(body.ids, body.status);
  }

  @Get(":id")
  detail(@Param("id") id: string) {
    return this.businesses.detail(id);
  }

  @Patch(":id")
  update(@Param("id") id: string, @Body(new ZodPipe(businessUpdateSchema)) body: z.output<typeof businessUpdateSchema>) {
    return this.businesses.update(id, body);
  }

  @Delete(":id")
  remove(@Param("id") id: string) {
    return this.businesses.remove([id]);
  }

  @Post(":id/notes")
  addNote(@Param("id") id: string, @Body(new ZodPipe(noteCreateSchema)) body: { body: string }) {
    return this.businesses.addNote(id, body.body);
  }

  @Delete(":id/notes/:noteId")
  deleteNote(@Param("id") id: string, @Param("noteId") noteId: string) {
    return this.businesses.deleteNote(id, noteId);
  }
}
