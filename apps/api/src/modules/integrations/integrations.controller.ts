import { Controller, Get, Post } from "@nestjs/common";
import type { IntegrationStatus } from "@leadlens/shared";
import { PrismaService } from "../../common/prisma.service.js";
import { StorageService } from "../../common/storage.service.js";
import { BrowserManager } from "../crawler/browser.manager.js";
import { AnthropicService } from "./anthropic.service.js";
import { GooglePlacesClient } from "./google-places.client.js";
import { HunterClient } from "./hunter.client.js";

@Controller()
export class IntegrationsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly anthropic: AnthropicService,
    private readonly hunter: HunterClient,
    private readonly google: GooglePlacesClient,
    private readonly storage: StorageService,
    private readonly browsers: BrowserManager,
  ) {}

  @Get("health")
  async health() {
    const db = await this.prisma.isConnected();
    return { ok: true, version: "0.1.0", database: db.connected };
  }

  /** Configuration status only: never returns keys or parts of keys. */
  @Get("integrations/status")
  async status(): Promise<IntegrationStatus> {
    const database = await this.prisma.isConnected();
    return {
      database,
      anthropic: { configured: this.anthropic.isConfigured() },
      hunter: { configured: this.hunter.isConfigured() },
      googlePlaces: {
        configured: this.google.isConfigured(),
        usedThisMonth: database.connected ? await this.google.usedThisMonth() : 0,
        monthlyLimit: this.google.monthlyLimit(),
      },
      storage: database.connected ? await this.storage.isWritable() : { path: "(needs database for settings)", writable: false },
      bucket: await this.storage.bucketStatus(),
      browser: this.browsers.availability(),
    };
  }

  @Post("integrations/anthropic/test")
  testAnthropic() {
    return this.anthropic.testConnection();
  }

  @Post("integrations/hunter/test")
  async testHunter() {
    try {
      const res = await this.hunter.account();
      const d = res.data;
      const credits = d.requests?.credits;
      return { ok: true, message: `Connected (${d.plan_name ?? "Hunter"} plan${credits ? `, ${credits.available - credits.used} credits left` : ""}).` };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }

  @Post("integrations/google-places/test")
  async testGooglePlaces() {
    try {
      await this.google.testKey();
      const used = await this.google.usedThisMonth();
      return { ok: true, message: `Connected. ${used} of ${this.google.monthlyLimit()} searches used this month (this test was free).` };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  }
}
