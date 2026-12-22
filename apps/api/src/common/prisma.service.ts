import { Injectable, Logger, OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { env } from "../config/env.js";

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    // The pg adapter connects lazily, so the API can start (and report the problem) without a database.
    super({ adapter: new PrismaPg({ connectionString: env.databaseUrl || "postgresql://invalid" , max: 5 }) });
    if (!env.databaseUrl) this.logger.warn("DATABASE_URL is not set. Add your Neon connection string to .env.");
  }

  async isConnected(): Promise<{ connected: boolean; error: string | null }> {
    if (!env.databaseUrl) return { connected: false, error: "DATABASE_URL is not set" };
    try {
      await this.$queryRaw`SELECT 1`;
      return { connected: true, error: null };
    } catch (e) {
      return { connected: false, error: e instanceof Error ? e.message.split("\n").pop()!.slice(0, 300) : String(e) };
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
