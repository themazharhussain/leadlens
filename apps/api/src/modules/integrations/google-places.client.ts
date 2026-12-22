import { Inject, Injectable, Logger, Optional } from "@nestjs/common";
import { PrismaService } from "../../common/prisma.service.js";
import { env } from "../../config/env.js";
import type { FetchLike } from "./hunter.client.js";

/**
 * Google Places API (New) client: https://developers.google.com/maps/documentation/places/web-service/text-search
 * Only Text Search is used. Auth is the X-Goog-Api-Key header, so the key never goes in a URL.
 *
 * Billing: Google bills each request at the highest tier of any field in the field mask. Website,
 * phone and rating are Enterprise fields (1,000 free requests a month, then charged). LeadLens
 * counts every billable request and refuses to send more once its own monthly limit is reached.
 */
export const GOOGLE_PLACES_FETCH = Symbol("GOOGLE_PLACES_FETCH");

const ENDPOINT = "https://places.googleapis.com/v1/places:searchText";
const DETAILS_ENDPOINT = "https://places.googleapis.com/v1/places/";
const BILLED_OPERATION = "places.searchText";
const DETAILS_OPERATION = "places.details";
/** Both count against LeadLens's monthly limit. */
const BILLED_OPERATIONS = [BILLED_OPERATION, DETAILS_OPERATION];

/** The fields a search asks for. Keep this short: every field can raise the price tier. */
export const SEARCH_FIELD_MASK = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.addressComponents",
  "places.websiteUri",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.googleMapsUri",
  "places.primaryTypeDisplayName",
  "places.businessStatus",
  "places.rating",
  "places.userRatingCount",
  "nextPageToken",
].join(",");

export class GooglePlacesError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** True when LeadLens's own monthly limit stopped the request (nothing was sent to Google). */
    readonly limitReached = false,
  ) {
    super(message);
    this.name = "GooglePlacesError";
  }
}

export interface GooglePlace {
  id: string;
  displayName?: { text?: string | null } | null;
  formattedAddress?: string | null;
  addressComponents?: { longText?: string | null; shortText?: string | null; types?: string[] | null }[] | null;
  websiteUri?: string | null;
  nationalPhoneNumber?: string | null;
  internationalPhoneNumber?: string | null;
  googleMapsUri?: string | null;
  primaryTypeDisplayName?: { text?: string | null } | null;
  businessStatus?: "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY" | string | null;
  rating?: number | null;
  userRatingCount?: number | null;
}

export interface TextSearchBody {
  textQuery: string;
  pageSize?: number;
  pageToken?: string;
  regionCode?: string;
  languageCode?: string;
}

@Injectable()
export class GooglePlacesClient {
  private readonly logger = new Logger(GooglePlacesClient.name);

  constructor(
    private readonly prisma: PrismaService,
    @Optional() @Inject(GOOGLE_PLACES_FETCH) private readonly fetchImpl?: FetchLike,
  ) {}

  isConfigured() {
    return !!env.googlePlacesApiKey;
  }

  monthlyLimit() {
    return env.googlePlacesMonthlyLimit;
  }

  /** Billable searches sent this calendar month (UTC). */
  async usedThisMonth(now = new Date()) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    return this.prisma.apiUsage.count({ where: { provider: "GOOGLE_PLACES", operation: { in: BILLED_OPERATIONS }, createdAt: { gte: start } } });
  }

  /** One page (up to 20 places) of a Text Search. Counts against the monthly limit. */
  async searchText(body: TextSearchBody): Promise<{ places: GooglePlace[]; nextPageToken?: string }> {
    await this.ensureAllowance();
    const res = await this.request<{ places?: GooglePlace[]; nextPageToken?: string }>(ENDPOINT, "POST", body, SEARCH_FIELD_MASK, BILLED_OPERATION);
    return { places: res.places ?? [], nextPageToken: res.nextPageToken };
  }

  /** Current rating, review count, phone and Maps link for one place (Place Details). Counts against the monthly limit. */
  async placeDetails(placeId: string): Promise<GooglePlace> {
    if (!/^[A-Za-z0-9_-]{1,300}$/.test(placeId)) throw new GooglePlacesError("That isn't a Google place ID.", 400);
    await this.ensureAllowance();
    return this.request<GooglePlace>(
      DETAILS_ENDPOINT + placeId,
      "GET",
      null,
      "id,rating,userRatingCount,nationalPhoneNumber,internationalPhoneNumber,googleMapsUri,businessStatus",
      DETAILS_OPERATION,
    );
  }

  private async ensureAllowance() {
    const used = await this.usedThisMonth();
    if (used >= this.monthlyLimit()) {
      throw new GooglePlacesError(
        `LeadLens has used its Google Places limit for this month (${used} of ${this.monthlyLimit()} searches), so it stopped to avoid charges. It resets on the 1st. To allow more, raise GOOGLE_PLACES_MONTHLY_LIMIT in .env.`,
        429,
        true,
      );
    }
  }

  /**
   * Checks the key with an IDs-only search. Google doesn't charge for IDs-only requests,
   * so this does not count against the monthly limit.
   */
  async testKey() {
    await this.request(ENDPOINT, "POST", { textQuery: "cafe", pageSize: 1 }, "places.id", "places.searchText.idsOnly");
  }

  private async request<T>(url: string, method: "GET" | "POST", body: TextSearchBody | null, fieldMask: string, operation: string): Promise<T> {
    if (!this.isConfigured()) throw new GooglePlacesError("Google Places is not configured. Add GOOGLE_PLACES_API_KEY to .env.", 400);
    const doFetch: FetchLike = this.fetchImpl ?? ((i, init) => fetch(i, init));
    let res: Response;
    try {
      res = await doFetch(url, {
        method,
        headers: {
          "X-Goog-Api-Key": env.googlePlacesApiKey,
          "X-Goog-FieldMask": fieldMask,
          ...(body ? { "content-type": "application/json" } : {}),
          accept: "application/json",
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      // The request never reached Google, so nothing is billed or counted.
      throw new GooglePlacesError(`Could not reach Google Places: ${(e as Error).message}`, 502);
    }
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string; status?: string } };
    if (!res.ok) {
      const detail = json.error?.message ?? res.statusText;
      const message =
        /api key not valid|API_KEY_INVALID/i.test(detail)
          ? "Google rejected the API key. Check GOOGLE_PLACES_API_KEY."
          : res.status === 403
            ? `Google refused the request. Make sure "Places API (New)" is enabled for the key's project, billing is turned on, and the key is allowed to use it. (${detail})`
            : res.status === 429
              ? "Google's quota for this key is used up (check the daily limit you set in Google Cloud)."
              : `Google Places error ${res.status}: ${detail}`;
      await this.record(operation, false, message);
      throw new GooglePlacesError(message, res.status);
    }
    await this.record(operation, true, null);
    return json as T;
  }

  private async record(operation: string, success: boolean, error: string | null) {
    try {
      await this.prisma.apiUsage.create({ data: { provider: "GOOGLE_PLACES", operation, success, error } });
    } catch (e) {
      this.logger.warn(`Could not record API usage: ${(e as Error).message}`);
    }
  }
}
