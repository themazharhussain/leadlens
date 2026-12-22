import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { DiscoveredBusiness, DiscoveryProviderInfo, DiscoveryResult, DiscoverySearch } from "@leadlens/shared";
import { ActivityService } from "../../common/activity.service.js";
import { BusinessesService, identityOf } from "../businesses/businesses.service.js";
import { DISCOVERY_PROVIDERS, type DiscoveryProvider } from "./discovery-provider.js";

@Injectable()
export class DiscoveryService {
  constructor(
    @Inject(DISCOVERY_PROVIDERS) private readonly providers: DiscoveryProvider[],
    private readonly businesses: BusinessesService,
    private readonly activity: ActivityService,
  ) {}

  async list(): Promise<DiscoveryProviderInfo[]> {
    return Promise.all(
      this.providers.map(async (p) => {
        const configured = p.isConfigured();
        return { ...p.info, configured, usage: configured && p.usage ? await p.usage() : null };
      }),
    );
  }

  private provider(id: string) {
    const p = this.providers.find((x) => x.info.id === id);
    if (!p) throw new NotFoundException(`Unknown discovery provider "${id}"`);
    if (!p.isConfigured()) throw new BadRequestException(`${p.info.name} is not configured. Add its API key to .env and restart the API.`);
    return p;
  }

  async search(q: DiscoverySearch): Promise<DiscoveryResult> {
    const p = this.provider(q.provider);
    if (q.noWebsiteOnly && !p.info.supports.noWebsiteOnly) throw new BadRequestException(`${p.info.name} only finds businesses that have a website. Use Google Maps to find ones without.`);
    const found = await p.search(q);
    const candidates = [];
    for (const b of found.businesses) {
      let duplicateOf: { id: string; name: string } | null = null;
      try {
        const dup = await this.businesses.findDuplicate(identityOf(b));
        if (dup) duplicateOf = { id: dup.id, name: dup.name };
      } catch {
        /* an unusable domain is shown, and rejected on import */
      }
      candidates.push({ ...b, duplicateOf });
    }
    await this.activity.log("discovery.search", `${p.info.name}: ${candidates.length} result${candidates.length === 1 ? "" : "s"} for ${describe(q)}`);
    return { provider: p.info.id, candidates, total: found.total, notes: found.notes };
  }

  async import(providerId: string, items: DiscoveredBusiness[], enrich: boolean, query?: Record<string, unknown>) {
    const p = this.provider(providerId);
    const notes: string[] = [];
    const rows: { row: number; data: unknown; externalId?: string | null; raw?: unknown }[] = [];
    for (const [i, item] of items.entries()) {
      let b = item;
      if (enrich && p.enrich) {
        const res = await p.enrich(b);
        b = res.business;
        notes.push(...res.notes);
      }
      rows.push({
        row: i + 1,
        externalId: b.externalId ?? null,
        raw: b.raw ?? undefined,
        data: {
          name: b.name,
          websiteUrl: b.websiteUrl ?? null,
          domain: b.domain ?? null,
          industry: b.industry ?? null,
          category: b.category ?? null,
          country: b.country ?? null,
          city: b.city ?? null,
          location: b.location ?? null,
          description: b.description ?? null,
          email: b.email ?? null,
          phone: b.phone ?? null,
          socialProfiles: b.socialProfiles ?? null,
          sourceUrl: b.sourceUrl ?? null,
        },
      });
    }
    const result = await this.businesses.importMany(rows, { source: p.source, query: query ?? null });
    if (result.created) await this.activity.log("discovery.import", `Saved ${result.created} business${result.created === 1 ? "" : "es"} from ${p.info.name}`);
    return { ...result, notes };
  }
}

function describe(q: DiscoverySearch) {
  return [q.industry, q.category, ...q.keywords, q.city, q.country].filter(Boolean).join(", ") || "all";
}
