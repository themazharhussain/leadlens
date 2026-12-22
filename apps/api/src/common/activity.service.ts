import { Injectable, Logger } from "@nestjs/common";
import { PrismaService } from "./prisma.service.js";

@Injectable()
export class ActivityService {
  private readonly logger = new Logger(ActivityService.name);
  constructor(private readonly prisma: PrismaService) {}

  /** Best effort: activity logging never breaks the operation that triggered it. */
  async log(type: string, message: string, businessId?: string | null) {
    try {
      await this.prisma.activityLog.create({ data: { type, message, businessId: businessId ?? null } });
    } catch (e) {
      this.logger.warn(`Could not write activity: ${(e as Error).message}`);
    }
  }
}
