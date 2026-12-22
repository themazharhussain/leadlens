import { Injectable } from "@nestjs/common";
import { CLAUDE_MODELS, DEFAULT_SETTINGS, type Settings, settingsSchema, settingsUpdateSchema } from "@leadlens/shared";
import type { z } from "zod";
import { PrismaService } from "../../common/prisma.service.js";
import { env } from "../../config/env.js";
import type { Prisma } from "../../generated/prisma/client.js";

const SETTINGS_KEY = "settings";
const QUEUE_PAUSED_KEY = "queuePaused";

@Injectable()
export class SettingsService {
  private cache: { value: Settings; at: number } | null = null;

  constructor(private readonly prisma: PrismaService) {}

  defaults(): Settings {
    const envModel = CLAUDE_MODELS.find((m) => m.id === env.anthropicModel)?.id;
    return { ...DEFAULT_SETTINGS, claudeModel: envModel ?? DEFAULT_SETTINGS.claudeModel, storageDir: env.storageDir || DEFAULT_SETTINGS.storageDir };
  }

  async get(): Promise<Settings> {
    if (this.cache && Date.now() - this.cache.at < 5000) return this.cache.value;
    const row = await this.prisma.appSetting.findUnique({ where: { key: SETTINGS_KEY } });
    const merged = { ...this.defaults(), ...((row?.value as Partial<Settings> | null) ?? {}) };
    // Stored values that no longer validate (e.g. after an upgrade) fall back to defaults.
    const parsed = settingsSchema.safeParse(merged);
    const value = parsed.success ? parsed.data : this.defaults();
    this.cache = { value, at: Date.now() };
    return value;
  }

  async update(patch: z.output<typeof settingsUpdateSchema>): Promise<Settings> {
    const next = settingsSchema.parse({ ...(await this.get()), ...patch });
    await this.prisma.appSetting.upsert({
      where: { key: SETTINGS_KEY },
      create: { key: SETTINGS_KEY, value: next as unknown as Prisma.InputJsonValue },
      update: { value: next as unknown as Prisma.InputJsonValue },
    });
    this.cache = { value: next, at: Date.now() };
    return next;
  }

  async reset(): Promise<Settings> {
    await this.prisma.appSetting.deleteMany({ where: { key: SETTINGS_KEY } });
    this.cache = null;
    return this.get();
  }

  async isQueuePaused(): Promise<boolean> {
    const row = await this.prisma.appSetting.findUnique({ where: { key: QUEUE_PAUSED_KEY } });
    return row?.value === true;
  }

  async setQueuePaused(paused: boolean) {
    await this.prisma.appSetting.upsert({
      where: { key: QUEUE_PAUSED_KEY },
      create: { key: QUEUE_PAUSED_KEY, value: paused },
      update: { value: paused },
    });
  }
}
