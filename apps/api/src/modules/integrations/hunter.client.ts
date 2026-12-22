import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { env } from "../../config/env.js";

/**
 * Hunter.io API v2 client (https://hunter.io/api-documentation/v2).
 * Endpoints used:
 *   POST /discover          find companies by location / keywords / industry (free call)
 *   GET  /companies/find    company enrichment: description, phone, location, socials
 *   GET  /domain-search     public (generic) email addresses for a domain (uses credits)
 *   GET  /account           plan and remaining credits
 * Auth is the X-API-KEY header; the key never goes in a URL.
 */
export const HUNTER_FETCH = Symbol("HUNTER_FETCH");
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class HunterError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "HunterError";
  }
}

export interface HunterDiscoverCompany {
  domain: string;
  organization: string | null;
  emails_count?: { personal?: number; generic?: number; total?: number };
}

export interface HunterDiscoverResponse {
  data: HunterDiscoverCompany[];
  meta: { results?: number; limit?: number; offset?: number; params?: unknown; filters?: unknown };
}

export interface HunterCompany {
  name?: string | null;
  domain?: string | null;
  description?: string | null;
  phone?: string | null;
  location?: string | null;
  geo?: { city?: string | null; state?: string | null; country?: string | null; countryCode?: string | null } | null;
  category?: { sector?: string | null; industryGroup?: string | null; industry?: string | null; subIndustry?: string | null } | null;
  linkedin?: { handle?: string | null } | null;
  twitter?: { handle?: string | null } | null;
  facebook?: { handle?: string | null } | null;
  instagram?: { handle?: string | null } | null;
  site?: { phoneNumbers?: string[] | null; emailAddresses?: string[] | null } | null;
}

export interface HunterDomainSearch {
  domain: string;
  organization: string | null;
  emails: { value: string; type: "personal" | "generic"; confidence: number; sources?: { uri: string }[] }[];
}

const BASE = "https://api.hunter.io/v2";

@Injectable()
export class HunterClient {
  private readonly logger = new Logger(HunterClient.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(HUNTER_FETCH) private readonly fetchImpl?: FetchLike,
  ) {}

  isConfigured() {
    return !!env.hunterApiKey;
  }

  discover(body: Record<string, unknown>) {
    return this.request<HunterDiscoverResponse>("POST", "/discover", { body }, "discover");
  }

  async findCompany(domain: string): Promise<HunterCompany | null> {
    try {
      const res = await this.request<{ data: HunterCompany }>("GET", "/companies/find", { query: { domain } }, "companies.find");
      return res.data;
    } catch (e) {
      if (e instanceof HunterError && e.status === 404) return null;
      throw e;
    }
  }

  async genericEmails(domain: string): Promise<HunterDomainSearch | null> {
    const res = await this.request<{ data: HunterDomainSearch }>(
      "GET",
      "/domain-search",
      { query: { domain, type: "generic", limit: "5" } },
      "domain-search",
    );
    return res.data ?? null;
  }

  account() {
    return this.request<{ data: { plan_name?: string; requests?: { searches?: { used: number; available: number }; credits?: { used: number; available: number } } } }>(
      "GET",
      "/account",
      {},
      "account",
    );
  }

  private async request<T>(method: "GET" | "POST", path: string, opts: { query?: Record<string, string>; body?: unknown }, operation: string): Promise<T> {
    if (!this.isConfigured()) throw new HunterError("Hunter is not configured. Add HUNTER_API_KEY to .env.", 400);
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) url.searchParams.set(k, v);
    const doFetch: FetchLike = this.fetchImpl ?? ((i, init) => fetch(i, init));
    let res: Response;
    try {
      res = await doFetch(url.toString(), {
        method,
        headers: {
          "X-API-KEY": env.hunterApiKey,
          accept: "application/json",
          ...(opts.body ? { "content-type": "application/json" } : {}),
        },
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      const message = `Could not reach Hunter.io: ${(e as Error).message}`;
      await this.record(operation, false, message);
      throw new HunterError(message, 502);
    }
    const json = (await res.json().catch(() => ({}))) as { errors?: { details?: string; id?: string }[] };
    if (!res.ok) {
      const detail = json.errors?.[0]?.details ?? res.statusText;
      const message =
        res.status === 401
          ? "Hunter rejected the API key. Check HUNTER_API_KEY."
          : res.status === 429
            ? "Hunter rate limit or monthly quota reached."
            : res.status === 403 && /plan|upgrade/i.test(detail)
              ? `Hunter: this feature needs a paid plan (${detail}).`
              : `Hunter error ${res.status}: ${detail}`;
      await this.record(operation, res.status === 404, message);
      throw new HunterError(message, res.status);
    }
    await this.record(operation, true, null);
    return json as T;
  }

  private async record(operation: string, success: boolean, error: string | null) {
    try {
      await this.prisma.apiUsage.create({ data: { provider: "HUNTER", operation, success, error } });
    } catch (e) {
      this.logger.warn(`Could not record API usage: ${(e as Error).message}`);
    }
  }
}
