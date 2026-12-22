import { BadRequestException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { DiscoveredBusiness, DiscoveryProviderInfo, DiscoveryResult, DiscoverySearch } from "@leadlens/shared";
import { ActivityService } from "../../common/activity.service.js";
import { PrismaService } from "../../common/prisma.service.js";
import { GooglePlacesClient } from "../integrations/google-places.client.js";
import { BusinessesService, identityOf } from "../businesses/businesses.service.js";
import { DISCOVERY_PROVIDERS, type DiscoveryProvider } from "./discovery-provider.js";

@Injectable()
export class DiscoveryService {
  constructor(
    @Inject(DISCOVERY_PROVIDERS) private readonly providers: DiscoveryProvider[],
    private readonly businesses: BusinessesService,
    private readonly activity: ActivityService,
    private readonly prisma: PrismaService,
    private readonly google: GooglePlacesClient,
  ) {}

  /** Re-reads one Google Maps business from Google: rating, review count, and phone / Maps link if missing. One billed request. */
  async refreshFromGoogle(businessId: string) {
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, include: { sources: { where: { source: "GOOGLE_PLACES" } } } });
    if (!business) throw new NotFoundException("Business not found");
    const placeId = business.sources.find((s) => s.externalId)?.externalId;
    if (!placeId) throw new BadRequestException(`${business.name} wasn't found through Google Maps, so there's no Google listing to refresh.`);
    if (!this.google.isConfigured()) throw new BadRequestException("Google Places is not configured. Add GOOGLE_PLACES_API_KEY to .env and restart the API.");
    const place = await this.google.placeDetails(placeId);
    await this.prisma.business.update({
      where: { id: businessId },
      data: {
        googleRating: place.rating ?? null,
        googleReviewCount: place.userRatingCount ?? null,
        phone: business.phone ?? place.internationalPhoneNumber ?? place.nationalPhoneNumber ?? null,
        sourceUrl: business.sourceUrl ?? place.googleMapsUri ?? null,
      },
    });
    const closed = place.businessStatus === "CLOSED_PERMANENTLY";
    await this.activity.log("discovery.refresh", `Refreshed ${business.name} from Google Maps${closed ? " (now marked permanently closed on Google)" : ""}`, businessId);
    return { rating: place.rating ?? null, reviewCount: place.userRatingCount ?? null, closedPermanently: closed };
  }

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
        if (dup) {
          duplicateOf = { id: dup.id, name: dup.name };
          // Already saved: keep its Google rating current with the data this search just returned.
          if (p.source === "GOOGLE_PLACES" && b.rating != null) await this.businesses.setGoogleRating(dup.id, b.rating, b.reviewCount ?? null);
        }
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
          googleRating: p.source === "GOOGLE_PLACES" ? (b.rating ?? null) : null,
          googleReviewCount: p.source === "GOOGLE_PLACES" ? (b.reviewCount ?? null) : null,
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
