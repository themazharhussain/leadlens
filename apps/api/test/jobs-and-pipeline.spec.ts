import fs from "node:fs";
import path from "node:path";
import request from "supertest";
import { AnalysisPipeline } from "../src/modules/analysis/analysis-pipeline.service.js";
import { JobWorker } from "../src/modules/jobs/job-worker.service.js";
import { JobsService } from "../src/modules/jobs/jobs.service.js";
import { StorageService } from "../src/common/storage.service.js";
import { startFixtureSite } from "./fixture-site.js";
import { createTestApp, fakeClaude, resetDb } from "./helpers.js";

describe("job queue, analysis pipeline and restart recovery", () => {
  let site: Awaited<ReturnType<typeof startFixtureSite>>;
  let ctx: Awaited<ReturnType<typeof createTestApp>>;
  let jobs: JobsService;
  let worker: JobWorker;

  const claude = fakeClaude((params) => {
    const text = JSON.stringify(params.messages);
    const url = site.url;
    if (!String(params.system).includes("senior web consultant")) return null;
    // The prompt-injection text from the site reaches Claude only inside the evidence block.
    expect(text).toContain("<website_evidence>");
    return {
      summary: "A dated bakery site that is hard to use on phones.",
      design: "Visually dated: default fonts, a <font> tag and a layout wider than the screen.",
      technical: "Broken image and a broken menu link.",
      mobile: "Not responsive.",
      functionality: "Ordering cakes requires a phone call.",
      findings: [
        { title: "Cake orders need a phone call", description: "Custom cakes can only be ordered by phone, so evening visitors cannot order.", category: "FUNCTIONALITY", severity: "MEDIUM", evidence: 'Homepage text: "Phone us to order a birthday cake or wedding cake".', evidenceUrl: url, screenshotRef: "screenshot:DESKTOP", recommendation: "Add an online order form with deposit payment.", suggestedService: "ECOMMERCE", confidence: "high" },
      ],
      opportunities: [{ service: "ECOMMERCE", problem: "Cake orders only by phone", businessBenefit: "Takes orders around the clock", findingIndexes: [0], priority: "HIGH", confidence: "high" }],
    };
  });

  beforeAll(async () => {
    site = await startFixtureSite();
    ctx = await createTestApp({ claude: claude.client });
    jobs = ctx.app.get(JobsService);
    worker = ctx.app.get(JobWorker);
    await ctx.prisma.appSetting.deleteMany();
  });
  afterAll(async () => {
    await ctx.app.close();
    await site.close();
  });
  beforeEach(async () => {
    await resetDb(ctx.prisma);
    // Keep crawls quick in tests.
    await request(ctx.server).put("/settings").send({ crawlerMaxPages: 3, crawlerLinkCheckLimit: 5, crawlerTimeoutMs: 20000 }).expect(200);
  });

  const newBusiness = (data: Record<string, unknown> = {}) =>
    ctx.prisma.business.create({ data: { name: "Rosie's Bakery", nameKey: `rosie|${Math.random()}`, websiteUrl: site.url, industry: "Bakery", city: "Leeds", ...data } });

  it("queues jobs once per business and lets only one worker claim a job", async () => {
    const b = await newBusiness();
    const first = await request(ctx.server).post("/analyses").send({ businessIds: [b.id, b.id] }).expect(201);
    expect(first.body.queued).toBe(1);
    const again = await request(ctx.server).post("/analyses").send({ businessIds: [b.id, "missing"] }).expect(201);
    expect(again.body.queued).toBe(0);
    expect(again.body.skipped.map((s: { reason: string }) => s.reason)).toEqual(["Already queued or running", "Business not found"]);
    expect((await ctx.prisma.business.findUnique({ where: { id: b.id } }))?.status).toBe("PENDING_ANALYSIS");

    const claims = await Promise.all([jobs.claimNext(), jobs.claimNext(), jobs.claimNext()]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(claims.find(Boolean)).toMatchObject({ status: "RUNNING", attempts: 1, lockedBy: jobs.workerId });
  });

  it("runs the whole pipeline: crawl, rules, Claude, opportunities, score, report", async () => {
    const b = await newBusiness();
    await request(ctx.server).post("/analyses").send({ businessIds: [b.id] }).expect(201);
    expect(await worker.tick()).toBe(true);

    const job = await ctx.prisma.analysisJob.findFirstOrThrow({ where: { businessId: b.id } });
    expect(job).toMatchObject({ status: "COMPLETED", progress: 100, step: "scored", lockedBy: null });

    const detail = (await request(ctx.server).get(`/analyses/${job.analysisId}`).expect(200)).body;
    expect(detail.status).toBe("COMPLETED");
    expect(detail.aiStatus).toBe("COMPLETED");
    expect(detail.pagesCrawled).toBeGreaterThanOrEqual(2);
    expect(detail.screenshots.map((s: { kind: string }) => s.kind)).toEqual(expect.arrayContaining(["DESKTOP", "MOBILE"]));
    const codes = detail.issues.map((i: { code: string | null }) => i.code);
    expect(codes).toEqual(expect.arrayContaining(["no-https", "no-viewport-meta", "broken-links", "broken-images", "outdated-copyright", "outdated-technology", "unsupported-software"]));
    expect(detail.issues.find((i: { code: string | null }) => i.code === "unsupported-software").evidence).toContain("PHP 7.4.33");
    const aiIssue = detail.issues.find((i: { source: string }) => i.source === "AI");
    expect(aiIssue).toMatchObject({ title: "Cake orders need a phone call", confidence: 0.9 });
    expect(aiIssue.screenshotId).toBe(detail.screenshots.find((s: { kind: string }) => s.kind === "DESKTOP").id);
    const services = detail.opportunities.map((o: { service: string }) => o.service);
    expect(services).toEqual(expect.arrayContaining(["ECOMMERCE", "WEBSITE_REDESIGN", "WEBSITE_MAINTENANCE"]));
    for (const o of detail.opportunities) expect(o.issueIds.length).toBeGreaterThan(0);
    expect(detail.leadScore.total).toBeGreaterThanOrEqual(40);
    expect(detail.leadScore.breakdown).toHaveLength(5);
    expect(detail.aiAssessment.mobile).toBe("Not responsive.");

    // Screenshots live on disk under storage/screenshots/{business}/{analysis}/, served by the API.
    const shot = await ctx.prisma.screenshot.findFirstOrThrow({ where: { analysisId: job.analysisId!, kind: "DESKTOP" } });
    expect(shot.filePath).toBe(`screenshots/${b.id}/${job.analysisId}/desktop-home.jpg`);
    const img = await request(ctx.server).get(`/screenshots/${shot.id}`).expect(200);
    expect(img.headers["content-type"]).toBe("image/jpeg");

    // The business is updated: score, priority, status, and contact details found on its own site.
    const business = await ctx.prisma.business.findUniqueOrThrow({ where: { id: b.id } });
    expect(business).toMatchObject({ latestAnalysisId: job.analysisId, leadScore: detail.leadScore.total, status: "QUALIFIED", email: "hello@rosies.example", phone: "+441130000000" });
    // The Instagram profile linked from the site is saved; the Facebook share button is not a page, so it isn't.
    expect(business.socialProfiles).toEqual({ instagram: "https://www.instagram.com/rosiesbakery/" });
    expect(await ctx.prisma.activityLog.count({ where: { businessId: b.id, type: "business.socials-found" } })).toBe(1);

    // Claude saw the screenshots and evidence; usage was recorded.
    const sent = claude.parse.mock.calls.at(-1)![0] as { messages: { content: { type: string }[] }[] };
    expect(sent.messages[0].content.filter((c) => c.type === "image")).toHaveLength(2);
    expect(await ctx.prisma.apiUsage.count({ where: { provider: "ANTHROPIC", operation: "website-analysis", success: true } })).toBe(1);

    // Leads, opportunities, dashboard and reports read the same real data.
    const leads = (await request(ctx.server).get("/leads").expect(200)).body;
    expect(leads.items[0]).toMatchObject({ id: b.id, recommendedService: expect.any(String), mainProblem: expect.any(String) });
    const opps = (await request(ctx.server).get("/opportunities?service=ECOMMERCE").expect(200)).body;
    expect(opps.items[0].business.name).toBe("Rosie's Bakery");
    expect(opps.items.every((o: { service: string }) => o.service === "ECOMMERCE")).toBe(true);
    // Service counts ignore the service filter, so every chip stays available while one is selected.
    expect(opps.byService.map((x: { service: string }) => x.service).sort()).toEqual([...new Set(services)].sort());
    const dash = (await request(ctx.server).get("/dashboard").expect(200)).body;
    expect(dash.totals).toMatchObject({ businesses: 1, withWebsite: 1, analysed: 1, pendingAnalyses: 0 });
    expect(dash.totals.opportunities).toBe(detail.opportunities.length);
    expect(dash.analysesPerDay.at(-1).completed).toBe(1);

    for (const format of ["html", "md", "json"]) {
      const res = await request(ctx.server).get(`/reports/${job.analysisId}/export?format=${format}`).expect(200);
      expect(res.headers["content-disposition"]).toMatch(/attachment; filename="rosie-s-bakery-report/);
      const saved = path.join(await ctx.app.get(StorageService).root(), res.headers["x-saved-to"]);
      expect(fs.existsSync(saved)).toBe(true);
    }
    const html = (await request(ctx.server).get(`/reports/${job.analysisId}/export?format=html`)).text;
    expect(html).toContain("data:image/jpeg;base64,");
    expect(html).toContain("Generated by LeadLens");
    expect(html).not.toContain("<script>window.__ignored");

    // A screenshot whose file has gone from storage is reported, not silently dropped.
    fs.rmSync(path.join(await ctx.app.get(StorageService).root(), shot.filePath));
    const htmlMissing = (await request(ctx.server).get(`/reports/${job.analysisId}/export?format=html`)).text;
    expect(htmlMissing).toContain("1 screenshot file is missing from storage.");
    expect(htmlMissing).not.toContain("None captured.");
  });

  it("analyses a business with no website without crawling", async () => {
    const b = await ctx.prisma.business.create({ data: { name: "No Site Cafe", nameKey: "no site cafe|york", city: "York", phone: "01904 1" } });
    await jobs.enqueueAnalyses([b.id]);
    const before = site.hits.length;
    await worker.tick();
    expect(site.hits.length).toBe(before);
    const a = await ctx.prisma.websiteAnalysis.findFirstOrThrow({ where: { businessId: b.id }, include: { issues: true, opportunities: true, leadScore: true } });
    expect(a).toMatchObject({ status: "COMPLETED", aiStatus: "SKIPPED", pagesCrawled: 0 });
    expect(a.issues.map((i) => i.code)).toEqual(["no-website"]);
    expect(a.opportunities.map((o) => o.service)).toEqual(["WEBSITE_DEVELOPMENT"]);
    expect(a.leadScore?.breakdown).toBeTruthy();
  });

  it("supports pause, resume, cancel and retry with state checks", async () => {
    const b = await newBusiness();
    const { jobIds } = await jobs.enqueueAnalyses([b.id]);
    const id = jobIds[0];
    await request(ctx.server).post(`/jobs/${id}/resume`).expect(400); // not paused
    await request(ctx.server).post(`/jobs/${id}/pause`).expect(201);
    expect(await worker.tick()).toBe(false); // paused jobs are not picked up
    await request(ctx.server).post(`/jobs/${id}/resume`).expect(201);
    await request(ctx.server).post(`/jobs/${id}/cancel`).expect(201);
    expect((await ctx.prisma.analysisJob.findUnique({ where: { id } }))?.status).toBe("CANCELLED");
    expect((await ctx.prisma.business.findUnique({ where: { id: b.id } }))?.status).toBe("NEW");
    await request(ctx.server).post(`/jobs/${id}/cancel`).expect(400);
    await request(ctx.server).post(`/jobs/${id}/retry`).expect(201);
    expect((await ctx.prisma.analysisJob.findUnique({ where: { id } }))).toMatchObject({ status: "PENDING", attempts: 0 });

    // Pausing the whole queue stops new work.
    await request(ctx.server).post("/jobs/queue").send({ paused: true }).expect(201);
    expect(await worker.tick()).toBe(false);
    await request(ctx.server).post("/jobs/queue").send({ paused: false }).expect(201);
  });

  it("pauses a running job at the next checkpoint and finishes it after resume", async () => {
    const b = await newBusiness();
    const { jobIds } = await jobs.enqueueAnalyses([b.id]);
    const id = jobIds[0];
    const running = worker.tick();
    for (let i = 0; i < 100; i++) {
      const j = await ctx.prisma.analysisJob.findUnique({ where: { id } });
      if (j?.status === "RUNNING") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    await jobs.pause(id);
    await running;
    expect(await ctx.prisma.analysisJob.findUnique({ where: { id } })).toMatchObject({ status: "PAUSED", lockedBy: null });
    await jobs.resume(id);
    await worker.tick();
    expect((await ctx.prisma.analysisJob.findUnique({ where: { id } }))?.status).toBe("COMPLETED");
  });

  it("recovers a job interrupted by a restart and resumes after its last completed step", async () => {
    const b = await newBusiness();
    const { jobIds } = await jobs.enqueueAnalyses([b.id]);
    const id = jobIds[0];
    const claimed = (await jobs.claimNext())!;
    const pipeline = ctx.app.get(AnalysisPipeline);

    // Simulate the API dying right after the crawl step was saved.
    await expect(
      pipeline.run(claimed, {
        checkpoint: async () => {
          const j = await ctx.prisma.analysisJob.findUnique({ where: { id } });
          if (j?.step === "crawled") throw new Error("process killed");
        },
        progress: (pct, msg, step) => jobs.progress(id, pct, msg, step),
      }),
    ).rejects.toThrow("process killed");
    await ctx.prisma.analysisJob.update({ where: { id }, data: { heartbeatAt: new Date(Date.now() - 5 * 60_000) } });
    expect((await ctx.prisma.analysisJob.findUnique({ where: { id } }))).toMatchObject({ status: "RUNNING", step: "crawled" });

    // On the next start, the stale job goes back to the queue and resumes without recrawling.
    const recovered = await jobs.recoverStale();
    expect(recovered).toEqual({ requeued: 1, failed: 0 });
    expect((await ctx.prisma.analysisJob.findUnique({ where: { id } }))?.status).toBe("PENDING");
    const homeHits = site.hits.filter((h) => h === "/").length;
    await worker.tick();
    expect(site.hits.filter((h) => h === "/").length).toBe(homeHits);
    const done = await ctx.prisma.analysisJob.findUniqueOrThrow({ where: { id } });
    expect(done).toMatchObject({ status: "COMPLETED", attempts: 2, analysisId: claimed.analysisId ?? done.analysisId });
    expect(await ctx.prisma.websiteAnalysis.count({ where: { businessId: b.id } })).toBe(1);
    expect(await ctx.prisma.leadScore.count({ where: { businessId: b.id } })).toBe(1);
  });

  it("fails jobs that keep getting interrupted", async () => {
    const b = await newBusiness();
    const { jobIds } = await jobs.enqueueAnalyses([b.id]);
    await ctx.prisma.analysisJob.update({ where: { id: jobIds[0] }, data: { status: "RUNNING", attempts: 3, heartbeatAt: new Date(Date.now() - 600_000) } });
    expect(await jobs.recoverStale()).toEqual({ requeued: 0, failed: 1 });
    expect((await ctx.prisma.analysisJob.findUnique({ where: { id: jobIds[0] } }))?.status).toBe("FAILED");
  });

  it("marks a job failed with a clear error when the business is unreachable", async () => {
    const b = await ctx.prisma.business.create({ data: { name: "Gone", nameKey: "gone|", websiteUrl: "https://gone.invalid/", domain: "gone.invalid" } });
    await jobs.enqueueAnalyses([b.id]);
    await worker.tick();
    const a = await ctx.prisma.websiteAnalysis.findFirstOrThrow({ where: { businessId: b.id }, include: { issues: true } });
    // An unresolvable domain is a finding (and a strong lead), not a crash.
    expect(a.status).toBe("COMPLETED");
    expect(a.issues.map((i) => i.code)).toEqual(["domain-not-resolving"]);
  });

  it("gives no score or findings when the site is up but refuses the inspection browser", async () => {
    const b = await newBusiness({ name: "Guarded Shop", nameKey: "guarded|", websiteUrl: `${site.url}guarded`, status: "DISCOVERED" });
    await jobs.enqueueAnalyses([b.id]);
    await worker.tick();
    const a = await ctx.prisma.websiteAnalysis.findFirstOrThrow({ where: { businessId: b.id }, include: { issues: true, opportunities: true, leadScore: true } });
    expect(a.status).toBe("COMPLETED");
    expect(a.issues).toEqual([]);
    expect(a.opportunities).toEqual([]);
    expect(a.leadScore).toBeNull();
    const fresh = await ctx.prisma.business.findUniqueOrThrow({ where: { id: b.id } });
    expect(fresh).toMatchObject({ leadScore: null, leadPriority: null, status: "NEW", latestAnalysisId: a.id });
  });
});
