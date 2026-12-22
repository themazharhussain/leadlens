import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { z } from "zod";
import { PrismaService } from "../../common/prisma.service.js";
import { env } from "../../config/env.js";
import { SettingsService } from "../settings/settings.service.js";

/** The slice of the SDK client LeadLens uses. Tests inject a fake implementing it. */
export type ClaudeClient = Pick<Anthropic, "beta" | "models">;
export const CLAUDE_CLIENT_FACTORY = Symbol("CLAUDE_CLIENT_FACTORY");
export type ClaudeClientFactory = () => ClaudeClient;

export class AiError extends Error {
  constructor(
    message: string,
    readonly kind: "not_configured" | "auth" | "rate_limit" | "refusal" | "truncated" | "invalid_output" | "api",
  ) {
    super(message);
    this.name = "AiError";
  }
}

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5", "claude-opus-5", "claude-fable-5-1", "claude-fable-5-2"]);
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export interface StructuredRequest<S extends z.ZodType> {
  operation: string;
  businessId?: string | null;
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  schema: S;
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
}

@Injectable()
export class AnthropicService {
  private readonly logger = new Logger(AnthropicService.name);
  private client: ClaudeClient | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: SettingsService,
    @Optional() @Inject(CLAUDE_CLIENT_FACTORY) private readonly factory?: ClaudeClientFactory,
  ) {}

  /** True when an API key is set, or the machine is signed in with `ant auth login`. */
  isConfigured(): boolean {
    if (this.factory) return true;
    if (env.anthropicApiKey) return true;
    const configDir = process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), ".config");
    return fs.existsSync(path.join(configDir, "anthropic"));
  }

  private getClient(): ClaudeClient {
    if (this.factory) return this.factory();
    if (!this.isConfigured()) throw new AiError("Claude is not configured. Add ANTHROPIC_API_KEY to .env.", "not_configured");
    // Zero-argument client: reads ANTHROPIC_API_KEY, or an `ant auth login` profile.
    this.client ??= new Anthropic({ maxRetries: 2, timeout: 5 * 60 * 1000 });
    return this.client;
  }

  async model(): Promise<string> {
    return (await this.settings.get()).claudeModel;
  }

  /** Cheap connectivity check: fetches the configured model's metadata (no tokens used). */
  async testConnection(): Promise<{ ok: boolean; model: string; message: string }> {
    const model = await this.model();
    try {
      const info = await this.getClient().models.retrieve(model);
      return { ok: true, model, message: `Connected. ${info.display_name} is available.` };
    } catch (e) {
      return { ok: false, model, message: this.describe(e).message };
    }
  }

  /** Calls Claude with a Zod-defined structured output, validates it, and records usage. */
  async parseStructured<S extends z.ZodType>(req: StructuredRequest<S>): Promise<{ data: z.output<S>; model: string }> {
    const model = await this.model();
    const client = this.getClient();
    const useFallback = FALLBACK_MODELS.has(model);
    let usage: Anthropic.Beta.BetaUsage | undefined;
    try {
      const response = await client.beta.messages.parse({
        model,
        max_tokens: req.maxTokens ?? 16000,
        system: req.system,
        messages: [{ role: "user", content: req.content }],
        output_config: { effort: req.effort ?? "medium", format: betaZodOutputFormat(req.schema) },
        ...(useFallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
      });
      usage = response.usage;
      if (response.stop_reason === "refusal") {
        throw new AiError(`Claude declined this request${response.stop_details?.category ? ` (${response.stop_details.category})` : ""}.`, "refusal");
      }
      if (response.stop_reason === "max_tokens") throw new AiError("Claude's answer was cut off (max tokens reached).", "truncated");
      // The SDK checks the JSON shape; this re-check also enforces our length and range limits.
      const checked = req.schema.safeParse(response.parsed_output);
      if (!checked.success) {
        const first = checked.error.issues[0];
        throw new AiError(`Claude returned data that failed validation at ${first?.path.join(".") || "root"}: ${first?.message}`, "invalid_output");
      }
      await this.record(req, response.model ?? model, true, usage, null);
      return { data: checked.data, model: response.model ?? model };
    } catch (e) {
      const err = e instanceof AiError ? e : this.describe(e);
      await this.record(req, model, false, usage, err.message);
      throw err;
    }
  }

  private describe(e: unknown): AiError {
    if (e instanceof AiError) return e;
    if (e instanceof Anthropic.AuthenticationError) return new AiError("Claude rejected the API key. Check ANTHROPIC_API_KEY.", "auth");
    if (e instanceof Anthropic.PermissionDeniedError) return new AiError("This API key cannot use the selected model.", "auth");
    if (e instanceof Anthropic.NotFoundError) return new AiError("The selected Claude model was not found. Pick another in Settings.", "api");
    if (e instanceof Anthropic.RateLimitError) return new AiError("Claude rate limit reached. Try again in a minute.", "rate_limit");
    if (e instanceof Anthropic.BadRequestError) return new AiError(`Claude rejected the request: ${e.message}`, "api");
    if (e instanceof Anthropic.APIError) return new AiError(`Claude API error ${e.status ?? ""}: ${e.message}`.trim(), "api");
    if (e instanceof Anthropic.AnthropicError && /credentials|api key|apiKey/i.test(e.message)) {
      return new AiError("Claude is not configured. Add ANTHROPIC_API_KEY to .env.", "not_configured");
    }
    return new AiError(e instanceof Error ? e.message : String(e), "api");
  }

  private async record(req: { operation: string; businessId?: string | null }, model: string, success: boolean, usage: Anthropic.Beta.BetaUsage | undefined, error: string | null) {
    try {
      await this.prisma.apiUsage.create({
        data: {
          provider: "ANTHROPIC",
          operation: req.operation,
          model,
          inputTokens: usage?.input_tokens ?? null,
          outputTokens: usage?.output_tokens ?? null,
          cacheReadTokens: usage?.cache_read_input_tokens ?? null,
          cacheCreationTokens: usage?.cache_creation_input_tokens ?? null,
          success,
          error: error?.slice(0, 1000) ?? null,
          businessId: req.businessId ?? null,
        },
      });
    } catch (e) {
      this.logger.warn(`Could not record API usage: ${(e as Error).message}`);
    }
  }
}
