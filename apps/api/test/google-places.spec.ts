import request from "supertest";
import { buildTextSearch, classifyWebsite, placeToBusiness } from "../src/modules/discovery/google-places.provider.js";
import { SEARCH_FIELD_MASK } from "../src/modules/integrations/google-places.client.js";
import { createTestApp, resetDb } from "./helpers.js";

const base = { provider: "google-places", keywords: [] as string[], maxResults: 25, noWebsiteOnly: false };

describe("Google Places provider", () => {
  it("builds a text query from the search form", () => {
    expect(buildTextSearch({ ...base, industry: "Plumbers", city: "Leeds", country: "GB" })).toEqual({
      textQuery: "Plumbers in Leeds, United Kingdom",
      regionCode: "GB",
      languageCode: "en",
    });
    expect(buildTextSearch({ ...base, category: "Italian", industry: "Restaurants", keywords: ["family run"] }).textQuery).toBe("Italian Restaurants family run");
    expect(() => buildTextSearch({ ...base, city: "Leeds" })).toThrow(/needs something to look for/);
  });

  it("tells a business's own site from social pages and listings", () => {
    expect(classifyWebsite(null)).toEqual({ kind: "none" });
    expect(classifyWebsite("http://www.rosiesbakery.co.uk/")).toMatchObject({ kind: "own", domain: "rosiesbakery.co.uk" });
    expect(classifyWebsite("https://m.facebook.com/rosies")).toMatchObject({ kind: "social", network: "facebook" });
    expect(classifyWebsite("https://x.com/rosies")).toMatchObject({ kind: "social", network: "twitter" });
    expect(classifyWebsite("https://linktr.ee/rosies")).toMatchObject({ kind: "listing", host: "linktr.ee" });
    expect(classifyWebsite("https://rosies.business.site/")).toMatchObject({ kind: "listing", host: "business.site" });
    expect(classifyWebsite("https://www.yell.com/biz/rosies")).toMatchObject({ kind: "listing", host: "yell.com" });
  });

  it("maps a place to a business without inventing anything", () => {
    const b = placeToBusiness({
      id: "place-1",
      displayName: { text: "Rosie's Plumbing" },
      formattedAddress: "1 High St, Leeds LS1 1AA, UK",
      addressComponents: [
        { longText: "Leeds", shortText: "Leeds", types: ["postal_town"] },
        { longText: "United Kingdom", shortText: "GB", types: ["country", "political"] },
      ],
      websiteUri: "https://www.facebook.com/rosiesplumbing",
      internationalPhoneNumber: "+44 113 000 0000",
      googleMapsUri: "https://maps.google.com/?cid=1",
      primaryTypeDisplayName: { text: "Plumber" },
      rating: 4.7,
      userRatingCount: 31,
    });
    expect(b).toMatchObject({
      externalId: "place-1",
      name: "Rosie's Plumbing",
      domain: null,
      websiteUrl: null,
      industry: "Plumber",
      city: "Leeds",
      country: "GB",
      phone: "+44 113 000 0000",
      email: null,
      socialProfiles: { facebook: "https://www.facebook.com/rosiesplumbing" },
      sourceUrl: "https://maps.google.com/?cid=1",
      rating: 4.7,
      reviewCount: 31,
    });
    expect(b.description).toMatch(/facebook page instead of a website/);
  });
});

describe("discovery API with a mocked Google Places", () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  let status = 200;
  const place = (id: string, name: string, websiteUri: string | null, extra: Record<string, unknown> = {}) => ({
    id,
    displayName: { text: name },
    websiteUri,
    addressComponents: [
      { longText: "Leeds", shortText: "Leeds", types: ["postal_town"] },
      { longText: "United Kingdom", shortText: "GB", types: ["country"] },
    ],
    googleMapsUri: `https://maps.google.com/?cid=${id}`,
    businessStatus: "OPERATIONAL",
    ...extra,
  });
  let ratingP1 = 4.6;
  const pages = (): Record<string, unknown> => ({
    first: {
      places: [
        place("p1", "No Site Plumbing", null, { rating: ratingP1, userRatingCount: 94 }),
        place("p2", "Own Site Plumbing", "https://ownsiteplumbing.example/"),
        place("p3", "Facebook Plumbing", "https://facebook.com/fbplumbing"),
        place("p4", "Closed Plumbing", null, { businessStatus: "CLOSED_PERMANENTLY" }),
      ],
      nextPageToken: "page-2",
    },
    "page-2": {
      places: [
        place("p5", "Dublin Plumbing", null, { addressComponents: [{ longText: "Ireland", shortText: "IE", types: ["country"] }] }),
        place("p6", "Another No Site", null),
      ],
    },
  });
  const fakeFetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const json = (body: unknown, code = status) => new Response(JSON.stringify(body), { status: code, headers: { "content-type": "application/json" } });
    if (status !== 200) return json({ error: { code: status, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } });
    if (url.startsWith("https://places.googleapis.com/v1/places/") && !url.endsWith(":searchText"))
      return json({ id: url.split("/").pop(), rating: 4.9, userRatingCount: 120, nationalPhoneNumber: "0113 496 0001", googleMapsUri: "https://maps.google.com/?cid=fresh" });
    const body = JSON.parse(String(init?.body)) as { pageToken?: string };
    const mask = (init?.headers as Record<string, string>)["X-Goog-FieldMask"];
    if (mask === "places.id") return json({ places: [{ id: "x" }] });
    return json(pages()[body.pageToken ?? "first"]);
  };

  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    process.env.GOOGLE_PLACES_API_KEY = "google-test-key";
    ctx = await createTestApp({ googleFetch: fakeFetch });
  });
  afterAll(async () => {
    process.env.GOOGLE_PLACES_API_KEY = "";
    process.env.GOOGLE_PLACES_MONTHLY_LIMIT = "";
    await ctx.app.close();
  });
  beforeEach(async () => {
    status = 200;
    calls.length = 0;
    ratingP1 = 4.6;
    process.env.GOOGLE_PLACES_MONTHLY_LIMIT = "";
    await resetDb(ctx.prisma);
    await ctx.prisma.apiUsage.deleteMany();
  });

  it("finds businesses without a website and imports them", async () => {
    const search = await request(ctx.server)
      .post("/discovery/search")
      .send({ provider: "google-places", industry: "Plumbers", city: "Leeds", country: "GB", noWebsiteOnly: true, maxResults: 10 })
      .expect(201);
    expect(search.body.candidates.map((c: { name: string }) => c.name)).toEqual(["No Site Plumbing", "Facebook Plumbing", "Another No Site"]);
    expect(search.body.notes.join(" ")).toMatch(/Used 2 Google requests.*1 with a website of their own were hidden.*1 permanently closed.*1 outside GB/);

    // The key and field mask go in headers, never the URL.
    expect(calls[0].url).toBe("https://places.googleapis.com/v1/places:searchText");
    const headers = calls[0].init?.headers as Record<string, string>;
    expect(headers["X-Goog-Api-Key"]).toBe("google-test-key");
    expect(headers["X-Goog-FieldMask"]).toBe(SEARCH_FIELD_MASK);
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ textQuery: "Plumbers in Leeds, United Kingdom", regionCode: "GB", pageSize: 20 });
    expect(JSON.parse(String(calls[1].init?.body))).toMatchObject({ pageToken: "page-2" });

    const imported = await request(ctx.server)
      .post("/discovery/import")
      .send({ provider: "google-places", businesses: search.body.candidates.map(({ duplicateOf, ...b }: { duplicateOf: unknown }) => b) })
      .expect(201);
    expect(imported.body.created).toBe(3);
    const fb = await ctx.prisma.business.findFirst({ where: { name: "Facebook Plumbing" }, include: { sources: true } });
    expect(fb).toMatchObject({ domain: null, websiteUrl: null, city: "Leeds", country: "GB", status: "DISCOVERED" });
    expect(fb?.socialProfiles).toEqual({ facebook: "https://facebook.com/fbplumbing" });
    expect(fb?.sources[0]).toMatchObject({ source: "GOOGLE_PLACES", externalId: "p3", sourceUrl: "https://maps.google.com/?cid=p3" });
    const rated = await ctx.prisma.business.findFirst({ where: { name: "No Site Plumbing" } });
    expect(rated).toMatchObject({ googleRating: 4.6, googleReviewCount: 94 });
    const listed = await request(ctx.server).get("/businesses").query({ q: "No Site Plumbing" }).expect(200);
    expect(listed.body.items[0]).toMatchObject({ googleRating: 4.6, googleReviewCount: 94 });
    ratingP1 = 4.8;

    // A second search spots the businesses that are already saved.
    const again = await request(ctx.server).post("/discovery/search").send({ provider: "google-places", industry: "Plumbers", city: "Leeds", country: "GB", noWebsiteOnly: true }).expect(201);
    expect(again.body.candidates.every((c: { duplicateOf: unknown }) => c.duplicateOf)).toBe(true);
    // Searching again refreshes the saved rating at no extra cost.
    expect((await ctx.prisma.business.findFirst({ where: { name: "No Site Plumbing" } }))?.googleRating).toBe(4.8);
  });

  it("refreshes one business's rating from Google, counted against the limit", async () => {
    const search = await request(ctx.server).post("/discovery/search").send({ provider: "google-places", industry: "Plumbers", maxResults: 1 }).expect(201);
    await request(ctx.server).post("/discovery/import").send({ provider: "google-places", businesses: search.body.candidates.map(({ duplicateOf, ...b }: { duplicateOf: unknown }) => b) }).expect(201);
    const saved = await ctx.prisma.business.findFirstOrThrow({ where: { name: "No Site Plumbing" } });
    calls.length = 0;

    const res = await request(ctx.server).post(`/discovery/google-places/refresh/${saved.id}`).expect(201);
    expect(res.body).toEqual({ rating: 4.9, reviewCount: 120, closedPermanently: false });
    expect(calls[0].url).toBe("https://places.googleapis.com/v1/places/p1");
    expect(calls[0].init?.method).toBe("GET");
    // The rating is updated, a missing phone is filled in, and the existing Maps link is kept.
    expect(await ctx.prisma.business.findUnique({ where: { id: saved.id } })).toMatchObject({ googleRating: 4.9, googleReviewCount: 120, phone: "0113 496 0001", sourceUrl: "https://maps.google.com/?cid=p1" });
    expect((await request(ctx.server).get("/integrations/status").expect(200)).body.googlePlaces.usedThisMonth).toBe(2);

    const manual = await request(ctx.server).post("/businesses").send({ name: "Hand Added" }).expect(201);
    const refused = await request(ctx.server).post(`/discovery/google-places/refresh/${manual.body.id}`).expect(400);
    expect(refused.body.message).toMatch(/wasn't found through Google Maps/);
  });

  it("stops at LeadLens's monthly limit before calling Google", async () => {
    process.env.GOOGLE_PLACES_MONTHLY_LIMIT = "1";
    // The first page is allowed; the second would go over, so the search stops with what it has.
    const first = await request(ctx.server).post("/discovery/search").send({ provider: "google-places", industry: "Plumbers", maxResults: 5 }).expect(201);
    expect(first.body.candidates).toHaveLength(3);
    expect(first.body.notes.join(" ")).toMatch(/Stopped early/);
    expect(calls).toHaveLength(1);
    const blocked = await request(ctx.server).post("/discovery/search").send({ provider: "google-places", industry: "Plumbers", maxResults: 5 }).expect(429);
    expect(blocked.body.message).toMatch(/used its Google Places limit for this month \(1 of 1/);
    expect(calls).toHaveLength(1);

    const providers = await request(ctx.server).get("/discovery/providers").expect(200);
    expect(providers.body.find((p: { id: string }) => p.id === "google-places").usage).toMatchObject({ used: 1, limit: 1 });
  });

  it("tests the key for free and explains a bad key", async () => {
    const test = await request(ctx.server).post("/integrations/google-places/test").expect(201);
    expect(test.body).toMatchObject({ ok: true });
    expect((calls[0].init?.headers as Record<string, string>)["X-Goog-FieldMask"]).toBe("places.id");
    // The IDs-only test doesn't count against the monthly limit.
    const status1 = await request(ctx.server).get("/integrations/status").expect(200);
    expect(status1.body.googlePlaces).toEqual({ configured: true, usedThisMonth: 0, monthlyLimit: 900 });

    status = 400;
    const bad = await request(ctx.server).post("/discovery/search").send({ provider: "google-places", industry: "Plumbers" }).expect(400);
    expect(bad.body.message).toMatch(/rejected the API key/);
    await request(ctx.server).post("/discovery/search").send({ provider: "google-places", city: "Leeds" }).expect(400);
  });
});
