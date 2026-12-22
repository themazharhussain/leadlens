import request from "supertest";
import { buildDiscoverBody, companyToEnrichment } from "../src/modules/discovery/hunter.provider.js";
import { createTestApp, resetDb } from "./helpers.js";

describe("Hunter discovery provider", () => {
  it("builds Discover filters from the search form", () => {
    expect(buildDiscoverBody({ provider: "hunter", country: "GB", city: "Leeds", industry: "Restaurants", category: null, keywords: ["vegan"], maxResults: 20, noWebsiteOnly: false })).toEqual({
      limit: 20,
      headquarters_location: { include: [{ country: "GB", city: "Leeds" }] },
      keywords: { include: ["Restaurants", "vegan"], match: "any" },
    });
    expect(() => buildDiscoverBody({ provider: "hunter", city: "Leeds", keywords: [], maxResults: 5, noWebsiteOnly: false })).toThrow(/needs a country/);
  });

  it("maps company enrichment into business fields", () => {
    expect(
      companyToEnrichment({
        description: "Bakery",
        phone: "+44 1",
        geo: { city: "Leeds", countryCode: "GB" },
        category: { industry: "Food Production" },
        linkedin: { handle: "company/rosies" },
        twitter: { handle: "rosies" },
      }),
    ).toMatchObject({
      description: "Bakery",
      phone: "+44 1",
      city: "Leeds",
      country: "GB",
      industry: "Food Production",
      socialProfiles: { linkedin: "https://www.linkedin.com/company/rosies", twitter: "https://twitter.com/rosies" },
    });
  });
});

describe("discovery API with a mocked Hunter", () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  let status = 200;
  const fakeFetch = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const path = new URL(url).pathname;
    const json = (body: unknown, code = status) => new Response(JSON.stringify(body), { status: code, headers: { "content-type": "application/json" } });
    if (status !== 200) return json({ errors: [{ details: "nope" }] });
    if (path === "/v2/discover")
      return json({
        data: [
          { domain: "rosies-bakery.example", organization: "Rosie's Bakery" },
          { domain: "already-here.example", organization: "Already Here" },
        ],
        meta: { results: 2, filters: { keywords: ["bakery"] } },
      });
    if (path === "/v2/companies/find") return json({ data: { description: "Family bakery", phone: "+44 113 000", geo: { city: "Leeds", countryCode: "GB" }, facebook: { handle: "rosies" } } });
    if (path === "/v2/domain-search") return json({ data: { domain: "rosies-bakery.example", organization: "Rosie's", emails: [{ value: "hello@rosies-bakery.example", type: "generic", confidence: 92, sources: [{ uri: "https://rosies-bakery.example/contact" }] }] } });
    if (path === "/v2/account") return json({ data: { plan_name: "Free", requests: { credits: { used: 3, available: 50 } } } });
    return json({}, 404);
  };

  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    process.env.HUNTER_API_KEY = "test-key";
    ctx = await createTestApp({ hunterFetch: fakeFetch });
  });
  afterAll(async () => {
    process.env.HUNTER_API_KEY = "";
    await ctx.app.close();
  });
  beforeEach(async () => {
    status = 200;
    calls.length = 0;
    await resetDb(ctx.prisma);
  });

  it("searches, flags duplicates, and imports with enrichment", async () => {
    await request(ctx.server).post("/businesses").send({ name: "Already Here", websiteUrl: "already-here.example" }).expect(201);
    const providers = await request(ctx.server).get("/discovery/providers").expect(200);
    expect(providers.body[0]).toMatchObject({ id: "hunter", configured: true });
    expect(providers.body[0].limitations.join(" ")).toMatch(/cannot find businesses without a website/);
    // Hunter can't filter for businesses without a website.
    await request(ctx.server).post("/discovery/search").send({ industry: "Bakery", noWebsiteOnly: true }).expect(400);
    calls.length = 0;

    const search = await request(ctx.server).post("/discovery/search").send({ country: "gb", city: "Leeds", industry: "Bakery", maxResults: 10 }).expect(201);
    expect(search.body.candidates).toHaveLength(2);
    expect(search.body.candidates[1].duplicateOf.name).toBe("Already Here");
    // The key goes in a header, never the URL.
    expect(calls[0].url).not.toContain("test-key");
    expect((calls[0].init?.headers as Record<string, string>)["X-API-KEY"]).toBe("test-key");
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ limit: 10, headquarters_location: { include: [{ country: "GB", city: "Leeds" }] } });

    const imported = await request(ctx.server)
      .post("/discovery/import")
      .send({ provider: "hunter", enrich: true, businesses: search.body.candidates.map(({ duplicateOf, ...b }: { duplicateOf: unknown }) => b) })
      .expect(201);
    expect(imported.body.created).toBe(1);
    expect(imported.body.duplicates).toHaveLength(1);
    const saved = await ctx.prisma.business.findUnique({ where: { domain: "rosies-bakery.example" }, include: { sources: true } });
    expect(saved).toMatchObject({ status: "DISCOVERED", email: "hello@rosies-bakery.example", phone: "+44 113 000", description: "Family bakery" });
    expect(saved?.sources[0]).toMatchObject({ source: "HUNTER", externalId: "rosies-bakery.example" });
    expect(await ctx.prisma.apiUsage.count({ where: { provider: "HUNTER" } })).toBeGreaterThanOrEqual(3);
  });

  it("explains Hunter errors and reports connection status", async () => {
    status = 401;
    const res = await request(ctx.server).post("/discovery/search").send({ keywords: ["bakery"] }).expect(502);
    expect(res.body.message).toMatch(/rejected the API key/);
    status = 200;
    const test = await request(ctx.server).post("/integrations/hunter/test").expect(201);
    expect(test.body).toMatchObject({ ok: true });
    expect(test.body.message).toMatch(/47 credits left/);
    await request(ctx.server).post("/discovery/search").send({}).expect(400);
  });
});
