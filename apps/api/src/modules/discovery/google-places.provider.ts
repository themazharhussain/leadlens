import { BadRequestException, Injectable } from "@nestjs/common";
import type { DiscoveredBusiness, DiscoverySearch, SocialProfiles } from "@leadlens/shared";
import { normalizeDomain, normalizeWebsiteUrl } from "@leadlens/shared";
import { type GooglePlace, GooglePlacesClient, GooglePlacesError, type TextSearchBody } from "../integrations/google-places.client.js";
import type { DiscoveryProvider } from "./discovery-provider.js";

/** Google returns at most 60 places (3 pages of 20) for one Text Search. */
const MAX_PAGES = 3;
const PAGE_SIZE = 20;

const SOCIAL_HOSTS: Record<string, keyof SocialProfiles> = {
  "facebook.com": "facebook",
  "fb.com": "facebook",
  "instagram.com": "instagram",
  "linkedin.com": "linkedin",
  "twitter.com": "twitter",
  "x.com": "twitter",
  "youtube.com": "youtube",
  "tiktok.com": "tiktok",
};

/**
 * Hosts that are a profile or listing on someone else's platform, not the business's own site.
 * Many businesses share these hosts, so they can't be used as a business's domain either.
 */
const LISTING_HOSTS = [
  "linktr.ee",
  "linkin.bio",
  "sites.google.com",
  "business.site",
  "g.page",
  "google.com",
  "goo.gl",
  "bit.ly",
  "wa.me",
  "whatsapp.com",
  "yell.com",
  "checkatrade.com",
  "mybuilder.com",
  "ratedpeople.com",
  "trustatrader.com",
  "bark.com",
  "yelp.com",
  "tripadvisor.com",
  "tripadvisor.co.uk",
  "treatwell.co.uk",
  "fresha.com",
  "booksy.com",
  "setmore.com",
  "square.site",
  "ubereats.com",
  "deliveroo.co.uk",
  "just-eat.co.uk",
  "opentable.com",
  "opentable.co.uk",
];

const hostMatches = (host: string, base: string) => host === base || host.endsWith(`.${base}`);

export type WebsiteKind =
  | { kind: "none" }
  | { kind: "own"; url: string; domain: string }
  | { kind: "social"; network: keyof SocialProfiles; url: string }
  | { kind: "listing"; url: string; host: string };

/** Sorts what Google lists as a "website" into the business's own site, a social profile, or a listing. Exported for tests. */
export function classifyWebsite(uri: string | null | undefined): WebsiteKind {
  const url = normalizeWebsiteUrl(uri ?? null);
  const domain = url ? normalizeDomain(url) : null;
  if (!url || !domain) return { kind: "none" };
  for (const [base, network] of Object.entries(SOCIAL_HOSTS)) if (hostMatches(domain, base)) return { kind: "social", network, url };
  const listing = LISTING_HOSTS.find((base) => hostMatches(domain, base));
  if (listing) return { kind: "listing", url, host: listing };
  return { kind: "own", url, domain };
}

/** Builds the Text Search request from our search form. Exported for tests. */
export function buildTextSearch(q: DiscoverySearch): TextSearchBody {
  const terms = [...new Set([q.category, q.industry, ...q.keywords].map((t) => t?.trim()).filter((t): t is string => !!t))];
  if (terms.length === 0) throw new BadRequestException("Google Maps needs something to look for. Add an industry or keyword, like “plumbers” or “dentists”.");
  const country = q.country ? countryName(q.country) : null;
  const place = [q.city, country].filter(Boolean).join(", ");
  return {
    textQuery: place ? `${terms.join(" ")} in ${place}` : terms.join(" "),
    ...(q.country ? { regionCode: q.country } : {}),
    languageCode: "en",
  };
}

function countryName(code: string) {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function component(p: GooglePlace, type: string) {
  return p.addressComponents?.find((c) => c.types?.includes(type)) ?? null;
}

/** Maps one place to a discovered business. Exported for tests. */
export function placeToBusiness(p: GooglePlace): DiscoveredBusiness & { website: WebsiteKind } {
  const website = classifyWebsite(p.websiteUri);
  const city = component(p, "postal_town")?.longText ?? component(p, "locality")?.longText ?? null;
  const country = component(p, "country")?.shortText ?? null;
  const social: SocialProfiles | null = website.kind === "social" ? { [website.network]: website.url } : null;
  const description =
    website.kind === "social"
      ? `Google Maps lists a ${website.network} page instead of a website of its own: ${website.url}`
      : website.kind === "listing"
        ? `Google Maps lists a ${website.host} page instead of a website of its own: ${website.url}`
        : null;
  return {
    externalId: p.id,
    name: p.displayName?.text?.trim() || "Unnamed place",
    domain: website.kind === "own" ? website.domain : null,
    websiteUrl: website.kind === "own" ? website.url : null,
    industry: p.primaryTypeDisplayName?.text ?? null,
    category: null,
    country,
    city,
    location: p.formattedAddress ?? null,
    description,
    email: null,
    phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
    socialProfiles: social,
    sourceUrl: p.googleMapsUri ?? null,
    rating: p.rating ?? null,
    reviewCount: p.userRatingCount ?? null,
    // Only the place ID and Maps link are kept as the raw record.
    raw: { placeId: p.id, googleMapsUri: p.googleMapsUri ?? null },
    website,
  };
}

@Injectable()
export class GooglePlacesDiscoveryProvider implements DiscoveryProvider {
  readonly source = "GOOGLE_PLACES" as const;
  readonly info = {
    id: "google-places",
    name: "Google Maps (Places API)",
    description:
      "Searches Google Maps listings by what a business does and where it is. Shows whether each business lists a website, with its phone number, address, rating and Maps link.",
    supports: { country: true, city: true, industry: true, category: true, keywords: true, noWebsiteOnly: true, enrich: false },
    limitations: [
      "Each page of up to 20 results is one paid request. Google gives 1,000 free a month; LeadLens stops at its own monthly limit (GOOGLE_PLACES_MONTHLY_LIMIT, 900 by default).",
      "Google returns at most 60 businesses per search.",
      "Google doesn't give email addresses. Phone numbers and Maps links are included.",
      "A Facebook page or directory listing in place of a website counts as “no website of its own”.",
      "Country is a preference, not a strict filter: results from other countries are dropped afterwards.",
    ],
  };

  constructor(private readonly google: GooglePlacesClient) {}

  isConfigured() {
    return this.google.isConfigured();
  }

  async usage() {
    const now = new Date();
    return {
      used: await this.google.usedThisMonth(now),
      limit: this.google.monthlyLimit(),
      period: now.toLocaleString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }),
    };
  }

  async search(q: DiscoverySearch) {
    const base = buildTextSearch(q);
    const want = Math.min(q.maxResults, PAGE_SIZE * MAX_PAGES);
    const businesses: DiscoveredBusiness[] = [];
    const seen = new Set<string>();
    let closed = 0;
    let otherCountry = 0;
    let withWebsite = 0;
    let requests = 0;
    let pageToken: string | undefined;
    let stoppedAtLimit = false;

    while (businesses.length < want && requests < MAX_PAGES) {
      // When filtering out businesses with websites, ask for full pages: many results get dropped.
      const pageSize = q.noWebsiteOnly ? PAGE_SIZE : Math.min(PAGE_SIZE, want - businesses.length);
      let page: Awaited<ReturnType<GooglePlacesClient["searchText"]>>;
      try {
        page = await this.google.searchText({ ...base, pageSize, ...(pageToken ? { pageToken } : {}) });
      } catch (e) {
        // Out of allowance after the first page: keep what was already found (and paid for).
        if (requests > 0 && e instanceof GooglePlacesError && e.limitReached) {
          stoppedAtLimit = true;
          break;
        }
        throw e;
      }
      requests++;
      for (const place of page.places) {
        if (seen.has(place.id)) continue;
        seen.add(place.id);
        if (place.businessStatus === "CLOSED_PERMANENTLY") {
          closed++;
          continue;
        }
        const b = placeToBusiness(place);
        if (q.country && b.country && b.country.toUpperCase() !== q.country) {
          otherCountry++;
          continue;
        }
        if (q.noWebsiteOnly && b.website.kind === "own") {
          withWebsite++;
          continue;
        }
        const { website: _website, ...business } = b;
        businesses.push(business);
        if (businesses.length >= want) break;
      }
      pageToken = page.nextPageToken;
      if (!pageToken) break;
    }

    const notes = [`Used ${requests} Google request${requests === 1 ? "" : "s"} for “${base.textQuery}”.`];
    if (stoppedAtLimit) notes.push("Stopped early: LeadLens's monthly Google limit was reached.");
    if (withWebsite) notes.push(`${withWebsite} with a website of their own were hidden.`);
    if (closed) notes.push(`${closed} permanently closed were left out.`);
    if (otherCountry) notes.push(`${otherCountry} outside ${q.country} were left out.`);
    return { businesses, total: businesses.length, notes };
  }
}
