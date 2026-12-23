import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { BrowserManager } from "../src/modules/crawler/browser.manager.js";
import { CrawlerService } from "../src/modules/crawler/crawler.service.js";
import { startFixtureSite } from "./fixture-site.js";

describe("CrawlerService (real Playwright against a local site)", () => {
  let site: Awaited<ReturnType<typeof startFixtureSite>>;
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "leadlens-shots-"));
  const browsers = new BrowserManager();
  const crawler = new CrawlerService(browsers);

  beforeAll(async () => {
    site = await startFixtureSite();
  });
  afterAll(async () => {
    await site.close();
    fs.rmSync(out, { recursive: true, force: true });
  });

  it("inspects the site, captures screenshots and gathers evidence", async () => {
    const progress: string[] = [];
    const result = await crawler.crawl(site.url, {
      maxPages: 4,
      depth: 1,
      timeoutMs: 20000,
      respectRobots: true,
      linkCheckLimit: 10,
      screenshots: { enabled: true, mobile: true, quality: 60, maxHeight: 2000 },
      output: { absolute: out, relative: "screenshots/b/a" },
      onProgress: (m) => void progress.push(m),
    });
    const { summary, pages, screenshots } = result;

    expect(summary.reachable).toBe(true);
    expect(summary.httpStatus).toBe(200);
    expect(summary.https).toBe(false);
    expect(summary.timing?.loadMs).toBeGreaterThan(0);
    expect(summary.copyrightYear).toBe(2015);
    expect(summary.technologies).toContain("jQuery 1.7.2");
    // Headers, cookies and the running page all feed technology detection, each with its evidence.
    const tech = Object.fromEntries((summary.techStack ?? []).map((t) => [t.name, t]));
    expect(tech.PHP).toMatchObject({ category: "BACKEND", version: "7.4.33", evidence: "Header x-powered-by: PHP/7.4.33" });
    expect(tech.Apache).toMatchObject({ category: "SERVER", version: "2.4.29" });
    expect(tech.React).toMatchObject({ category: "FRONTEND_FRAMEWORK", version: "18.2.0" });
    expect(tech.WordPress).toBeUndefined();

    // robots.txt disallows /private, so it must not be visited.
    expect(pages.map((p) => new URL(p.url).pathname)).not.toContain("/private");
    expect(site.hits).not.toContain("/private");
    expect(pages[0].hasViewportMeta).toBe(false);
    expect(pages.map((p) => new URL(p.url).pathname)).toEqual(expect.arrayContaining(["/", "/contact", "/about"]));
    expect(pages.find((p) => p.url.endsWith("/contact"))?.signals.contactForm).toBe(true);

    // Broken internal link and broken image are found with their status codes.
    expect(summary.brokenLinks.map((b) => [new URL(b.url).pathname, b.status])).toContainEqual(["/missing", 404]);
    expect(summary.failedRequests.some((r) => r.url.endsWith("/broken.png") && r.status === 404)).toBe(true);

    // No viewport tag: the phone lays out at ~980px, and the 1300px block still overflows it.
    expect(summary.mobile?.hasViewportMeta).toBe(false);
    expect(summary.mobile?.viewportWidthPx).toBeGreaterThan(390);
    expect(summary.mobile!.viewportWidthPx + summary.mobile!.horizontalOverflowPx).toBeGreaterThanOrEqual(1300);

    // Screenshots are real JPEG files under the requested folder.
    const kinds = screenshots.map((s) => s.kind);
    expect(kinds).toEqual(expect.arrayContaining(["DESKTOP", "MOBILE"]));
    for (const s of screenshots) {
      expect(s.filePath.startsWith("screenshots/b/a/")).toBe(true);
      const file = path.join(out, path.basename(s.filePath));
      const head = fs.readFileSync(file).subarray(0, 3);
      expect([...head]).toEqual([0xff, 0xd8, 0xff]);
      expect(s.bytes).toBeGreaterThan(1000);
    }
    // Without a viewport tag the phone shows the whole (zoomed-out) layout, so the capture is wider than 390.
    expect(screenshots.find((s) => s.kind === "MOBILE")!.width).toBeGreaterThanOrEqual(390);
    expect(progress.length).toBeGreaterThan(2);
  });

  it("does not call pages broken just because the browser couldn't load them", async () => {
    const { summary, pages } = await crawler.crawl(`${site.url}shop`, {
      maxPages: 6,
      depth: 1,
      timeoutMs: 10000,
      respectRobots: true,
      linkCheckLimit: 10,
      screenshots: { enabled: false, mobile: false, quality: 60, maxHeight: 2000 },
      output: { absolute: out, relative: "screenshots/b/shop" },
    });
    expect(pages.map((p) => new URL(p.url).pathname)).toEqual(["/shop"]);
    // Only the real 404 is reported; dropped browser connections were re-checked over HTTP and are fine.
    expect(summary.brokenLinks.map((b) => [new URL(b.url).pathname, b.status])).toEqual([["/shop/gone", 404]]);
    expect(summary.brokenLinks.every((b) => b.status !== null)).toBe(true);
    // The crawler backs off after repeated failures instead of trying every product in the browser.
    const browserTries = site.hits.filter((h) => h.startsWith("/shop/")).length;
    expect(browserTries).toBeLessThan(6 * 2);
    // "Checked N" counts only URLs whose status was actually seen: /shop plus the six products over HTTP.
    expect(summary.checkedLinks).toBe(7);
  });

  it("marks a site that answers HTTP but refuses the browser as blocked, not unreachable", async () => {
    const { summary, pages } = await crawler.crawl(`${site.url}guarded`, {
      maxPages: 2,
      depth: 0,
      timeoutMs: 8000,
      respectRobots: true,
      linkCheckLimit: 0,
      screenshots: { enabled: false, mobile: false, quality: 60, maxHeight: 2000 },
      output: { absolute: out, relative: "screenshots/b/guarded" },
    });
    expect(pages).toEqual([]);
    expect(summary.reachable).toBe(false);
    expect(summary.inspectionBlocked).toBe(true);
    expect(summary.error).toMatch(/answers normal requests \(HTTP 200\)/);
  });

  it("stops at a checkpoint when asked", async () => {
    let calls = 0;
    await expect(
      crawler.crawl(site.url, {
        maxPages: 4,
        depth: 1,
        timeoutMs: 20000,
        respectRobots: true,
        linkCheckLimit: 0,
        screenshots: { enabled: false, mobile: false, quality: 60, maxHeight: 2000 },
        output: { absolute: out, relative: "x" },
        checkpoint: async () => {
          if (++calls === 2) throw new Error("paused");
        },
      }),
    ).rejects.toThrow("paused");
  });

  it("reports domains that do not resolve instead of throwing", async () => {
    const result = await crawler.crawl("https://does-not-exist.invalid/", {
      maxPages: 1,
      depth: 0,
      timeoutMs: 10000,
      respectRobots: false,
      linkCheckLimit: 0,
      screenshots: { enabled: false, mobile: false, quality: 60, maxHeight: 1000 },
      output: { absolute: out, relative: "x" },
    });
    expect(result.summary.reachable).toBe(false);
    expect(result.summary.error).toMatch(/does not resolve/);
  });
});
