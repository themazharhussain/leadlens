import type { INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import { vi } from "vitest";
import { AppModule } from "../src/app.module.js";
import { PrismaService } from "../src/common/prisma.service.js";
import { CLAUDE_CLIENT_FACTORY, type ClaudeClient } from "../src/modules/integrations/anthropic.service.js";
import { GOOGLE_PLACES_FETCH } from "../src/modules/integrations/google-places.client.js";
import { HUNTER_FETCH, type FetchLike } from "../src/modules/integrations/hunter.client.js";
import { AllExceptionsFilter } from "../src/common/http-exception.filter.js";

export interface TestAppOptions {
  claude?: ClaudeClient | null;
  hunterFetch?: FetchLike | null;
  googleFetch?: FetchLike | null;
}

export async function createTestApp(opts: TestAppOptions = {}) {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(CLAUDE_CLIENT_FACTORY)
    .useValue(opts.claude ? () => opts.claude : null)
    .overrideProvider(HUNTER_FETCH)
    .useValue(opts.hunterFetch ?? null)
    .overrideProvider(GOOGLE_PLACES_FETCH)
    .useValue(opts.googleFetch ?? null)
    .compile();
  const app: INestApplication = moduleRef.createNestApplication({ logger: false });
  app.useGlobalFilters(new AllExceptionsFilter());
  await app.init();
  const prisma = app.get(PrismaService);
  return { app, moduleRef, prisma, server: app.getHttpServer() };
}

const TABLES = [
  "OutreachDraft",
  "LeadScore",
  "Opportunity",
  "WebsiteIssue",
  "Screenshot",
  "WebsitePage",
  "AnalysisJob",
  "WebsiteAnalysis",
  "Website",
  "BusinessNote",
  "BusinessSource",
  "Business",
  "ApiUsage",
  "AppSetting",
  "ActivityLog",
];

export async function resetDb(prisma: PrismaService) {
  await prisma.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
}

/** A fake Claude client: returns whatever `respond` gives for each parse() call. */
export function fakeClaude(respond: (params: Record<string, unknown>) => unknown, extra: Partial<{ stop_reason: string }> = {}) {
  const parse = vi.fn(async (params: Record<string, unknown>) => ({
    id: "msg_test",
    model: params.model,
    stop_reason: extra.stop_reason ?? "end_turn",
    stop_details: extra.stop_reason === "refusal" ? { category: "cyber" } : null,
    usage: { input_tokens: 1234, output_tokens: 321, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    content: [],
    parsed_output: respond(params),
  }));
  const client = {
    beta: { messages: { parse } },
    models: { retrieve: vi.fn(async (id: string) => ({ id, display_name: `Test ${id}` })) },
  } as unknown as ClaudeClient;
  return { client, parse };
}
