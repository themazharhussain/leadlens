import { Body, Controller, Get, Post, Put } from "@nestjs/common";
import { CLAUDE_MODELS, settingsUpdateSchema } from "@leadlens/shared";
import type { z } from "zod";
import { ZodPipe } from "../../common/zod.pipe.js";
import { SettingsService } from "./settings.service.js";

@Controller("settings")
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  async get() {
    return { settings: await this.settings.get(), models: CLAUDE_MODELS, defaults: this.settings.defaults() };
  }

  @Put()
  async update(@Body(new ZodPipe(settingsUpdateSchema)) body: z.output<typeof settingsUpdateSchema>) {
    return { settings: await this.settings.update(body) };
  }

  @Post("reset")
  async reset() {
    return { settings: await this.settings.reset() };
  }
}
