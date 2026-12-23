import type { CrawlSummary } from "@leadlens/shared";
import type { CrawledPage } from "../crawler/crawler.service.js";
import { runRuleChecks } from "./rule-checks.js";

const summary = (over: Partial<CrawlSummary> = {}): CrawlSummary => ({
  startUrl: "https://site.example/",
  finalUrl: "https://site.example/",
  reachable: true,
  httpStatus: 200,
  https: true,
  sslError: null,
  httpRedirectsToHttps: true,
  redirectChain: [],
  robotsAllowed: true,
  timing: { ttfbMs: 100, domContentLoadedMs: 600, loadMs: 1200, requestCount: 30, transferBytes: 900_000 },
  mobile: { hasViewportMeta: true, viewportWidthPx: 390, horizontalOverflowPx: 0, smallTextRatio: 0.05 },
  failedRequests: [],
  consoleErrors: [],
  brokenLinks: [],
  checkedLinks: 10,
  technologies: [],
  copyrightYear: 2026,
  error: null,
  ...over,
});

const page = (over: Partial<CrawledPage> = {}): CrawledPage => ({
  url: "https://site.example/",
  depth: 0,
  httpStatus: 200,
  loadMs: 1000,
  title: "Site",
  metaDescription: "A good site",
  hasViewportMeta: true,
  lang: "en",
  canonical: null,
  headings: { h1: ["Hello"], h2: [], h3: [] },
  text: "word ".repeat(300),
  wordCount: 300,
  links: { internal: [], external: [] },
  images: [],
  contacts: { emails: ["hi@site.example"], phones: ["+44123"], forms: 1, socials: {} },
  navigation: [],
  signals: { ecommerce: false, booking: false, liveChat: false, login: false, newsletter: false, contactForm: true, search: false, blog: false, testimonials: false, map: false, whatsapp: false, matched: [] },
  technologies: [],
  techStack: [],
  copyrightYear: 2026,
  outdatedMarkup: [],
  ...over,
});

const business = { name: "Site Co", industry: "Engineering", category: null, email: null, phone: null };
const now = new Date("2026-12-22T00:00:00Z");
const codes = (issues: ReturnType<typeof runRuleChecks>) => issues.map((i) => i.code).sort();

describe("runRuleChecks", () => {
  it("finds nothing wrong with a healthy site in a neutral industry", () => {
    expect(runRuleChecks({ business: { ...business, industry: "Manufacturing tools" }, websiteUrl: "https://site.example/", summary: summary(), pages: [page()], now }).filter((i) => i.code !== "no-online-shop")).toEqual([]);
  });

  it("flags a missing website as a critical website-development opportunity", () => {
    const issues = runRuleChecks({ business, websiteUrl: null, summary: null, pages: [], now });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ code: "no-website", severity: "CRITICAL", suggestedService: "WEBSITE_DEVELOPMENT" });
  });

  it("flags unresolvable domains and unreachable sites", () => {
    const dns = runRuleChecks({ business, websiteUrl: "https://gone.example/", summary: summary({ reachable: false, error: "The domain does not resolve in DNS (gone.example)." }), pages: [], now });
    expect(codes(dns)).toEqual(["domain-not-resolving"]);
    const down = runRuleChecks({ business, websiteUrl: "https://down.example/", summary: summary({ reachable: false, error: "Could not load: timeout" }), pages: [], now });
    expect(codes(down)).toEqual(["site-unreachable"]);
  });

  it("makes no findings when the site is up but refused the inspection browser", () => {
    const blocked = summary({ reachable: false, inspectionBlocked: true, error: "The site answers normal requests (HTTP 200) but did not load in the inspection browser" });
    expect(runRuleChecks({ business, websiteUrl: "https://shy.example/", summary: blocked, pages: [], now })).toEqual([]);
  });

  it("makes no findings when robots.txt forbids crawling", () => {
    expect(runRuleChecks({ business, websiteUrl: "https://x.example/", summary: summary({ robotsAllowed: false, reachable: false }), pages: [], now })).toEqual([]);
  });

  it("detects security, metadata, mobile, performance and broken-link problems with evidence", () => {
    const issues = runRuleChecks({
      business,
      websiteUrl: "http://site.example/",
      summary: summary({
        https: false,
        sslError: "Could not load https://site.example/: the SSL certificate has expired",
        timing: { ttfbMs: 900, domContentLoadedMs: 5000, loadMs: 9100, requestCount: 210, transferBytes: 12 * 1024 * 1024 },
        mobile: { hasViewportMeta: false, viewportWidthPx: 980, horizontalOverflowPx: 410, smallTextRatio: 0.6 },
        brokenLinks: [{ url: "https://site.example/old", status: 404, foundOn: "https://site.example/" }],
        failedRequests: [{ url: "https://site.example/logo.png", status: 404, resourceType: "image" }],
        copyrightYear: 2018,
        technologies: ["jQuery 1.8.3"],
      }),
      pages: [page({ title: null, metaDescription: null, hasViewportMeta: false, headings: { h1: [], h2: [], h3: [] }, outdatedMarkup: ["<font> tags (3)"] })],
      now,
    });
    expect(codes(issues)).toEqual(
      [
        "broken-images",
        "broken-links",
        "heavy-page",
        "missing-h1",
        "missing-meta-description",
        "missing-title",
        "mobile-horizontal-scroll",
        "mobile-small-text",
        "no-https",
        "no-viewport-meta",
        "outdated-copyright",
        "outdated-technology",
        "slow-load",
      ].sort(),
    );
    for (const i of issues) {
      expect(i.evidence.length).toBeGreaterThan(10);
      expect(i.confidence).toBeGreaterThan(0);
    }
    expect(issues.find((i) => i.code === "no-https")!.evidence).toMatch(/expired/);
    expect(issues.find((i) => i.code === "slow-load")!.evidence).toMatch(/Measured once.*9\.1 s/);
    expect(issues.find((i) => i.code === "mobile-horizontal-scroll")).toMatchObject({ severity: "HIGH", screenshotKind: "MOBILE" });
  });

  it("suggests booking for a salon without online booking and shop for a retailer without a cart", () => {
    const salon = runRuleChecks({ business: { ...business, industry: "Hair salon" }, websiteUrl: "https://s.example/", summary: summary(), pages: [page()], now });
    expect(salon.find((i) => i.code === "no-online-booking")?.suggestedService).toBe("BOOKING_SYSTEM");
    const shop = runRuleChecks({ business: { ...business, industry: "Florist" }, websiteUrl: "https://f.example/", summary: summary(), pages: [page()], now });
    expect(shop.find((i) => i.code === "no-online-shop")?.suggestedService).toBe("ECOMMERCE");
    const booked = page({ signals: { ...page().signals, booking: true } });
    expect(runRuleChecks({ business: { ...business, industry: "Hair salon" }, websiteUrl: "https://s.example/", summary: summary(), pages: [booked], now }).some((i) => i.code === "no-online-booking")).toBe(false);
  });

  it("flags sites with no way to make contact", () => {
    const silent = page({ contacts: { emails: [], phones: [], forms: 0, socials: {} }, signals: { ...page().signals, contactForm: false } });
    const issues = runRuleChecks({ business, websiteUrl: "https://q.example/", summary: summary(), pages: [silent], now });
    expect(issues.find((i) => i.code === "no-contact-method")).toMatchObject({ severity: "HIGH", suggestedService: "LEAD_GENERATION" });
  });
});
