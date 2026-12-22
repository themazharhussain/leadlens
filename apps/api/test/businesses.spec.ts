import request from "supertest";
import { createTestApp, resetDb } from "./helpers.js";

describe("database and businesses API", () => {
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
  });

  it("connects to PostgreSQL with all migrations applied", async () => {
    expect(await ctx.prisma.isConnected()).toEqual({ connected: true, error: null });
    const tables = await ctx.prisma.$queryRaw<{ table_name: string }[]>`SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'`;
    const names = tables.map((t) => t.table_name);
    for (const t of ["Business", "BusinessSource", "Website", "WebsiteAnalysis", "WebsitePage", "WebsiteIssue", "Screenshot", "Opportunity", "LeadScore", "AnalysisJob", "OutreachDraft", "BusinessNote", "ApiUsage", "AppSetting"]) {
      expect(names).toContain(t);
    }
    const health = await request(ctx.server).get("/health").expect(200);
    expect(health.body).toMatchObject({ ok: true, database: true });
  });

  it("creates, reads, updates and deletes a business", async () => {
    const created = await request(ctx.server)
      .post("/businesses")
      .send({ name: "Corner Café", websiteUrl: "www.cornercafe.example", industry: "Cafe", city: "York", country: "GB", email: "Hi@CornerCafe.example" })
      .expect(201);
    expect(created.body).toMatchObject({ name: "Corner Café", domain: "cornercafe.example", websiteUrl: "https://www.cornercafe.example/", email: "hi@cornercafe.example", status: "NEW", sources: ["MANUAL"] });
    const id = created.body.id;

    const detail = await request(ctx.server).get(`/businesses/${id}`).expect(200);
    expect(detail.body).toMatchObject({ id, analyses: [], notes: [], activeJob: null });

    const updated = await request(ctx.server).patch(`/businesses/${id}`).send({ phone: "01904 000000", status: "QUALIFIED" }).expect(200);
    expect(updated.body).toMatchObject({ phone: "01904 000000", status: "QUALIFIED", domain: "cornercafe.example" });

    const note = await request(ctx.server).post(`/businesses/${id}/notes`).send({ body: "Owner is Sam" }).expect(201);
    expect((await request(ctx.server).get(`/businesses/${id}`)).body.notes[0].body).toBe("Owner is Sam");
    await request(ctx.server).delete(`/businesses/${id}/notes/${note.body.id}`).expect(200);

    await request(ctx.server).delete(`/businesses/${id}`).expect(200);
    await request(ctx.server).get(`/businesses/${id}`).expect(404);
    expect(await ctx.prisma.activityLog.count()).toBeGreaterThan(0);
  });

  it("prevents duplicates by normalised domain and by name + city", async () => {
    await request(ctx.server).post("/businesses").send({ name: "Acme Plumbing", websiteUrl: "https://acme-plumbing.example/services" }).expect(201);
    const dup = await request(ctx.server).post("/businesses").send({ name: "Totally different", websiteUrl: "http://WWW.acme-plumbing.example" }).expect(409);
    expect(dup.body.message).toMatch(/same domain/);
    expect(dup.body.details.existingId).toBeTruthy();

    await request(ctx.server).post("/businesses").send({ name: "The Rose & Crown Ltd", city: "Bath" }).expect(201);
    await request(ctx.server).post("/businesses").send({ name: "rose and crown", city: "BATH" }).expect(409);
    await request(ctx.server).post("/businesses").send({ name: "rose and crown", city: "Bristol" }).expect(201);

    // Changing a business to collide with another is also refused.
    const other = await request(ctx.server).post("/businesses").send({ name: "Other", websiteUrl: "other.example" }).expect(201);
    await request(ctx.server).patch(`/businesses/${other.body.id}`).send({ websiteUrl: "acme-plumbing.example" }).expect(409);
  });

  it("lists with search, filters, sorting and pagination", async () => {
    for (let i = 1; i <= 7; i++) {
      await request(ctx.server)
        .post("/businesses")
        .send({ name: `Shop ${i}`, websiteUrl: i % 2 ? `shop${i}.example` : null, industry: i <= 3 ? "Florist" : "Bakery", city: "Leeds" })
        .expect(201);
    }
    await ctx.prisma.business.updateMany({ where: { name: "Shop 2" }, data: { leadScore: 90, leadPriority: "HIGH" } });
    await ctx.prisma.business.updateMany({ where: { name: "Shop 5" }, data: { leadScore: 50, leadPriority: "LOW" } });

    const page1 = await request(ctx.server).get("/businesses?pageSize=3&page=1&sort=name&order=asc").expect(200);
    expect(page1.body).toMatchObject({ total: 7, pageCount: 3, page: 1 });
    expect(page1.body.items.map((b: { name: string }) => b.name)).toEqual(["Shop 1", "Shop 2", "Shop 3"]);

    const florists = await request(ctx.server).get("/businesses?industry=florist").expect(200);
    expect(florists.body.total).toBe(3);
    const noSite = await request(ctx.server).get("/businesses?hasWebsite=no").expect(200);
    expect(noSite.body.items.every((b: { websiteUrl: string | null }) => b.websiteUrl === null)).toBe(true);
    const search = await request(ctx.server).get("/businesses?q=shop%207").expect(200);
    expect(search.body.items.map((b: { name: string }) => b.name)).toEqual(["Shop 7"]);
    const byScore = await request(ctx.server).get("/businesses?sort=leadScore&order=desc&pageSize=2").expect(200);
    expect(byScore.body.items.map((b: { name: string }) => b.name)).toEqual(["Shop 2", "Shop 5"]);
    const high = await request(ctx.server).get("/businesses?priority=HIGH").expect(200);
    expect(high.body.total).toBe(1);

    const ids = (await request(ctx.server).get("/businesses?industry=bakery")).body.items.map((b: { id: string }) => b.id);
    await request(ctx.server).post("/businesses/bulk/status").send({ ids, status: "ARCHIVED" }).expect(201);
    expect((await request(ctx.server).get("/businesses")).body.total).toBe(3); // archived are hidden by default
    expect((await request(ctx.server).get("/businesses?status=ARCHIVED")).body.total).toBe(4);
    await request(ctx.server).post("/businesses/bulk/delete").send({ ids }).expect(201);
    expect(await ctx.prisma.business.count()).toBe(3);
  });

  it("lists contact details and filters by how a business can be reached", async () => {
    await request(ctx.server)
      .post("/businesses")
      .send({ name: "Phone Only Plumbing", phone: "+44 113 496 0000", sourceUrl: "https://maps.google.com/?cid=1", socialProfiles: { facebook: "https://facebook.com/phoneonly" } })
      .expect(201);
    await request(ctx.server).post("/businesses").send({ name: "Email Bakery", email: "hello@emailbakery.example" }).expect(201);
    await request(ctx.server).post("/businesses").send({ name: "Silent Shop" }).expect(201);

    const all = await request(ctx.server).get("/businesses").query({ sort: "name", order: "asc" }).expect(200);
    expect(all.body.items[1]).toMatchObject({
      name: "Phone Only Plumbing",
      phone: "+44 113 496 0000",
      sourceUrl: "https://maps.google.com/?cid=1",
      socialProfiles: { facebook: "https://facebook.com/phoneonly" },
    });
    const names = async (query: Record<string, string>) => (await request(ctx.server).get("/businesses").query(query).expect(200)).body.items.map((b: { name: string }) => b.name);
    expect(await names({ contact: "phone" })).toEqual(["Phone Only Plumbing"]);
    expect(await names({ contact: "email" })).toEqual(["Email Bakery"]);
    expect(await names({ contact: "none" })).toEqual(["Silent Shop"]);
    expect(await names({ q: "496 0000" })).toEqual(["Phone Only Plumbing"]);

    const csv = await request(ctx.server).get("/businesses/export.csv").expect(200);
    expect(csv.text.split("\n")[0]).toContain("source url");
    expect(csv.text).toContain("https://maps.google.com/?cid=1");
  });

  it("imports and exports CSV, skipping duplicates and bad rows", async () => {
    await request(ctx.server).post("/businesses").send({ name: "Existing", websiteUrl: "existing.example" }).expect(201);
    const csv = [
      "Company,Website,City,Email,Facebook",
      "Alpha Dental,alpha-dental.example,Leeds,info@alpha-dental.example,facebook.com/alphadental",
      "Alpha Dental again,https://www.alpha-dental.example,Leeds,,",
      "Existing Copy,existing.example,,,",
      "Bad Email Co,,York,not-an-email,",
      "=HYPERLINK(\"x\"),formula.example,,,",
    ].join("\n");
    const res = await request(ctx.server).post("/businesses/import").send({ csv }).expect(201);
    expect(res.body.created).toBe(2);
    expect(res.body.duplicates.map((d: { reason: string }) => d.reason)).toEqual(["appears twice in this import", "same domain (existing.example)"]);
    expect(res.body.errors).toHaveLength(1);
    const alpha = await ctx.prisma.business.findUnique({ where: { domain: "alpha-dental.example" }, include: { sources: true } });
    expect(alpha?.sources[0].source).toBe("CSV");
    expect(alpha?.socialProfiles).toEqual({ facebook: "https://facebook.com/alphadental" });

    const out = await request(ctx.server).get("/businesses/export.csv").expect(200);
    expect(out.headers["content-type"]).toMatch(/text\/csv/);
    expect(out.text.split("\n")[0]).toContain('"name","website"');
    expect(out.text).toContain("Alpha Dental");
    // Formula cells are neutralised against CSV injection.
    expect(out.text).toContain(`"'=HYPERLINK`);

    const missingName = await request(ctx.server).post("/businesses/import").send({ csv: "website\nx.example" }).expect(201);
    expect(missingName.body.errors[0].message).toMatch(/name/);
  });

  it("returns consistent errors for invalid input and unknown records", async () => {
    const bad = await request(ctx.server).post("/businesses").send({ name: "", email: "x" }).expect(400);
    expect(bad.body).toMatchObject({ statusCode: 400, error: "BAD_REQUEST" });
    expect(bad.body.details.length).toBeGreaterThan(0);
    const badUrl = await request(ctx.server).post("/businesses").send({ name: "Local", websiteUrl: "http://192.168.1.10" }).expect(400);
    expect(badUrl.body.message).toMatch(/not a valid public website/);
    await request(ctx.server).get("/businesses/nope").expect(404);
    await request(ctx.server).get("/businesses?sort=hack").expect(400);
    await request(ctx.server).patch("/businesses/nope").send({ name: "x" }).expect(404);
    await request(ctx.server).get("/analyses/nope").expect(404);
    await request(ctx.server).get("/screenshots/nope").expect(404);
  });
});
