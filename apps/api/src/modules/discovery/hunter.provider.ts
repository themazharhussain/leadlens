import { BadRequestException, Injectable } from "@nestjs/common";
import type { DiscoveredBusiness, DiscoverySearch } from "@leadlens/shared";
import { type HunterCompany, HunterClient } from "../integrations/hunter.client.js";
import type { DiscoveryProvider } from "./discovery-provider.js";

const SOCIAL_BASE: Record<string, string> = {
  linkedin: "https://www.linkedin.com/",
  twitter: "https://twitter.com/",
  facebook: "https://www.facebook.com/",
  instagram: "https://www.instagram.com/",
};

/** Builds the Hunter Discover request body from our search form. Exported for tests. */
export function buildDiscoverBody(q: DiscoverySearch) {
  if (q.city && !q.country) throw new BadRequestException("Hunter needs a country when you filter by city. Add a two-letter country code.");
  const body: Record<string, unknown> = { limit: q.maxResults };
  if (q.country) body.headquarters_location = { include: [{ country: q.country, ...(q.city ? { city: q.city } : {}) }] };
  const keywords = [q.industry, q.category, ...q.keywords].filter((k): k is string => !!k && k.trim().length > 0);
  if (keywords.length) body.keywords = { include: [...new Set(keywords)], match: "any" };
  return body;
}

export function companyToEnrichment(c: HunterCompany): Partial<DiscoveredBusiness> {
  const socials: Record<string, string> = {};
  for (const key of ["linkedin", "twitter", "facebook", "instagram"] as const) {
    const handle = c[key]?.handle?.replace(/^\/+/, "");
    if (handle) socials[key] = /^https?:\/\//.test(handle) ? handle : SOCIAL_BASE[key] + handle;
  }
  return {
    description: c.description ?? undefined,
    phone: c.phone ?? c.site?.phoneNumbers?.[0] ?? undefined,
    location: c.location ?? undefined,
    city: c.geo?.city ?? undefined,
    country: c.geo?.countryCode ?? c.geo?.country ?? undefined,
    industry: c.category?.industry ?? c.category?.subIndustry ?? c.category?.sector ?? undefined,
    socialProfiles: Object.keys(socials).length ? socials : undefined,
  };
}

@Injectable()
export class HunterDiscoveryProvider implements DiscoveryProvider {
  readonly source = "HUNTER" as const;
  readonly info = {
    id: "hunter",
    name: "Hunter.io Discover",
    description: "Finds companies by headquarters location and keywords using Hunter's Discover API (a free call), then optionally enriches them with company data and public email addresses.",
    supports: { country: true, city: true, industry: true, category: true, keywords: true, noWebsiteOnly: false, enrich: true },
    limitations: [
      "Hunter only knows companies that have a domain, so it cannot find businesses without a website. Use Google Maps for those, or add them manually or by CSV.",
      "Industry and category are sent as keywords (matched against Hunter's company keywords), not as Hunter's fixed industry list.",
      "City filtering needs a country. Location is the company's headquarters, not every branch.",
      "Free plans return at most 100 results per search and cannot page further.",
      "Enrichment calls companies/find and domain-search, which use Hunter credits.",
    ],
  };

  constructor(private readonly hunter: HunterClient) {}

  isConfigured() {
    return this.hunter.isConfigured();
  }

  async search(q: DiscoverySearch) {
    const res = await this.hunter.discover(buildDiscoverBody(q));
    const notes: string[] = [];
    if (res.meta?.filters) notes.push(`Hunter applied filters: ${JSON.stringify(res.meta.filters)}`);
    const businesses: DiscoveredBusiness[] = (res.data ?? [])
      .filter((c) => !!c.domain)
      .map((c) => ({
        externalId: c.domain,
        name: c.organization?.trim() || c.domain,
        domain: c.domain,
        websiteUrl: `https://${c.domain}/`,
        // Hunter's search response has no industry: only keyword matching was applied, so these stay
        // empty rather than echoing the search term back as fact. Enrichment fills them from Hunter's profile.
        industry: null,
        category: null,
        country: q.country ?? null,
        city: q.city ?? null,
        location: [q.city, q.country].filter(Boolean).join(", ") || null,
        description: null,
        email: null,
        phone: null,
        socialProfiles: null,
        sourceUrl: null,
        raw: c,
      }));
    return { businesses, total: res.meta?.results ?? businesses.length, notes };
  }

  async enrich(b: DiscoveredBusiness) {
    const notes: string[] = [];
    if (!b.domain) return { business: b, notes };
    const next: DiscoveredBusiness = { ...b };
    try {
      const company = await this.hunter.findCompany(b.domain);
      if (company) {
        const e = companyToEnrichment(company);
        for (const [k, v] of Object.entries(e)) {
          const key = k as keyof DiscoveredBusiness;
          if (v !== undefined && (next[key] === null || next[key] === undefined || key === "industry")) (next as Record<string, unknown>)[key] = v;
        }
      } else notes.push(`${b.domain}: no company profile in Hunter`);
    } catch (e) {
      notes.push(`${b.domain}: company lookup failed (${(e as Error).message})`);
    }
    try {
      const search = await this.hunter.genericEmails(b.domain);
      const best = search?.emails?.filter((x) => x.type === "generic").sort((a, c) => c.confidence - a.confidence)[0];
      if (best) {
        next.email = best.value;
        next.sourceUrl ??= best.sources?.[0]?.uri ?? null;
      }
    } catch (e) {
      notes.push(`${b.domain}: email lookup failed (${(e as Error).message})`);
    }
    return { business: next, notes };
  }
}
