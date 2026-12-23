import { Injectable, Logger } from "@nestjs/common";
import type { CrawlSummary, DetectedTechnology, ScreenshotKind } from "@leadlens/shared";
import fs from "node:fs/promises";
import path from "node:path";
import type { BrowserContext, Page, Request } from "playwright";
import { env } from "../../config/env.js";
import { BlockedUrlError, HostVerdictCache, assertPublicUrl } from "../websites/url-guard.js";
import { BrowserManager } from "./browser.manager.js";
import { type ExtractedPage, extractPage, rankInternalLinks } from "./extractor.js";
import { detectTechnologies, mergeTechnologies, RUNTIME_PROBE, techLabel } from "./tech-detect.js";
import { type RobotsRules, isAllowedByRobots, parseRobots } from "./robots.js";
import { USER_AGENT, safeRequest } from "./safe-http.js";

export interface CrawlOptions {
  maxPages: number;
  depth: number;
  timeoutMs: number;
  respectRobots: boolean;
  linkCheckLimit: number;
  screenshots: { enabled: boolean; mobile: boolean; quality: number; maxHeight: number };
  /** Where screenshots go: absolute dir on disk and the matching path relative to storage. */
  output: { absolute: string; relative: string };
  /** Called between pages; throws to stop the crawl (pause / cancel). */
  checkpoint?: () => Promise<void>;
  onProgress?: (message: string, fraction: number) => Promise<void> | void;
}

export interface CrawledPage extends ExtractedPage {
  depth: number;
  httpStatus: number | null;
  loadMs: number | null;
}

export interface CrawlScreenshot {
  kind: ScreenshotKind;
  url: string;
  filePath: string;
  width: number;
  height: number;
  bytes: number;
}

export interface CrawlResult {
  summary: CrawlSummary;
  pages: CrawledPage[];
  screenshots: CrawlScreenshot[];
}

const MAX_REQUESTS_PER_CONTEXT = 600;
const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1 LeadLens/0.1 (website audit)";
const HOP_BY_HOP = new Set(["connection", "keep-alive", "transfer-encoding", "content-length", "content-encoding", "upgrade", "proxy-connection", "te", "trailer"]);
/** After this many page loads fail in a row, stop opening more pages: the site is refusing us, not broken. */
const MAX_FAILURES_IN_A_ROW = 3;

/** 401/403/429 mean "not for you" or "slow down", not a broken page. */
export function isBrokenStatus(status: number) {
  return status >= 400 && ![401, 403, 429].includes(status);
}

interface ContextState {
  requests: number;
  blocked: string[];
  documentErrors: Map<string, string>;
  documentBytes: number;
  failedRequests: CrawlSummary["failedRequests"];
  consoleErrors: string[];
}

@Injectable()
export class CrawlerService {
  private readonly logger = new Logger(CrawlerService.name);

  constructor(private readonly browsers: BrowserManager) {}

  private get guardOpts() {
    return { allowPrivate: env.allowPrivateTargets };
  }

  async crawl(startUrl: string, opts: CrawlOptions): Promise<CrawlResult> {
    const summary: CrawlSummary = {
      startUrl,
      finalUrl: null,
      reachable: false,
      httpStatus: null,
      https: false,
      sslError: null,
      httpRedirectsToHttps: null,
      redirectChain: [],
      robotsAllowed: true,
      inspectionBlocked: false,
      timing: null,
      mobile: null,
      failedRequests: [],
      consoleErrors: [],
      brokenLinks: [],
      checkedLinks: 0,
      technologies: [],
      techStack: [],
      copyrightYear: null,
      error: null,
    };
    const pages: CrawledPage[] = [];
    const screenshots: CrawlScreenshot[] = [];
    const techSightings: DetectedTechnology[][] = [];

    try {
      await assertPublicUrl(startUrl, this.guardOpts);
    } catch (e) {
      if (e instanceof BlockedUrlError && e.message.startsWith("Could not resolve")) {
        summary.error = `The domain does not resolve in DNS (${new URL(startUrl).hostname}).`;
        return { summary, pages, screenshots };
      }
      throw e;
    }

    const start = new URL(startUrl);
    const robots = opts.respectRobots ? await this.fetchRobots(start.origin) : null;
    const allowed = (u: string) => {
      if (!robots) return true;
      const url = new URL(u);
      return isAllowedByRobots(robots, url.pathname + url.search);
    };
    if (!allowed(startUrl)) {
      summary.robotsAllowed = false;
      summary.error = "robots.txt disallows crawling this site, so it was not inspected.";
      return { summary, pages, screenshots };
    }
    if (start.protocol === "https:") summary.httpRedirectsToHttps = await this.probeHttpRedirect(start);

    await opts.onProgress?.("Opening the browser", 0.05);
    /** Pages the browser couldn't load without an HTTP status: re-checked over HTTP before anything is called broken. */
    const unverified: { url: string; foundOn: string }[] = [];
    /** URLs whose HTTP status we actually know, for the "Checked N links" evidence. */
    const statusKnown = new Set<string>();
    await this.browsers.withBrowser(async (browser) => {
      const guard = new HostVerdictCache(this.guardOpts);
      const desktopState = this.newState();
      const desktop = await browser.newContext({
        viewport: { width: 1366, height: 768 },
        userAgent: USER_AGENT,
        acceptDownloads: false,
        serviceWorkers: "block",
      });
      await this.installGuards(desktop, guard, desktopState, opts.timeoutMs);
      let siteHost = start.hostname;
      try {
        const queue: { url: string; depth: number }[] = [{ url: startUrl, depth: 0 }];
        const visited = new Set<string>();
        let failuresInARow = 0;
        let throttled = false;
        while (queue.length && pages.length < opts.maxPages) {
          // A site that keeps refusing or rate-limiting the browser is not full of broken pages:
          // stop opening more of them and let the HTTP link check confirm what is really broken.
          if (failuresInARow >= MAX_FAILURES_IN_A_ROW || throttled) break;
          await opts.checkpoint?.();
          const { url, depth } = queue.shift()!;
          if (visited.has(url)) continue;
          visited.add(url);
          if (!allowed(url)) continue;
          const isHome = pages.length === 0;
          await opts.onProgress?.(`Inspecting ${url}`, 0.1 + 0.55 * (pages.length / opts.maxPages));

          const page = await desktop.newPage();
          page.on("console", (msg) => {
            if (msg.type() === "error" && desktopState.consoleErrors.length < 20) {
              desktopState.consoleErrors.push(msg.text().slice(0, 300));
            }
          });
          try {
            let visit = await this.visit(page, url, opts.timeoutMs, desktopState);
            if (!visit.ok && isHome && start.protocol === "https:") {
              // Some small-business sites have no working TLS: try plain HTTP before giving up.
              const httpUrl = url.replace(/^https:/, "http:");
              const retry = await this.visit(page, httpUrl, opts.timeoutMs, desktopState);
              if (retry.ok) {
                summary.sslError = visit.error;
                visit = retry;
              }
            }
            if (!visit.ok) {
              if (isHome) {
                summary.error = visit.error;
                break;
              }
              // No status code (timeout, abort, blocked): not evidence of a broken link. The HTTP check decides.
              unverified.push({ url, foundOn: summary.finalUrl ?? startUrl });
              failuresInARow++;
              continue;
            }
            const finalUrl = page.url();
            const finalHost = new URL(finalUrl).hostname;
            if (!isHome && finalHost.replace(/^www\./, "") !== siteHost.replace(/^www\./, "")) continue; // left the site
            if (!isHome && visit.status !== null && visit.status >= 400) {
              statusKnown.add(url);
              if (isBrokenStatus(visit.status)) {
                summary.brokenLinks.push({ url, status: visit.status, foundOn: summary.finalUrl ?? startUrl });
              } else {
                if (visit.status === 429) throttled = true;
                failuresInARow++;
              }
              continue;
            }
            failuresInARow = 0;
            statusKnown.add(url);

            const html = await page.content();
            const extracted = extractPage(html, finalUrl);
            // Full technology detection: markup plus this page's response headers and what the running page exposes.
            const runtime = await page.evaluate(RUNTIME_PROBE).catch(() => null);
            techSightings.push(detectTechnologies({ html, headers: visit.headers, runtime }));
            if (isHome) {
              siteHost = finalHost;
              summary.reachable = true;
              summary.finalUrl = finalUrl;
              summary.httpStatus = visit.status;
              summary.https = finalUrl.startsWith("https:");
              summary.redirectChain = visit.redirectChain;
              summary.timing = await this.timing(page, desktopState);
              if (opts.screenshots.enabled) {
                const shot = await this.screenshot(page, opts, "desktop-home", "DESKTOP", opts.screenshots.maxHeight);
                if (shot) screenshots.push(shot);
              }
            } else if (opts.screenshots.enabled) {
              const shot = await this.screenshot(page, opts, `page-${pages.length}`, "PAGE", 1600);
              if (shot) screenshots.push(shot);
            }
            pages.push({ ...extracted, depth, httpStatus: visit.status, loadMs: visit.loadMs });

            if (depth < opts.depth) {
              const sameHost = extracted.links.internal.filter((l) => new URL(l).hostname === finalHost);
              for (const next of rankInternalLinks(sameHost, visited)) {
                if (!queue.some((q) => q.url === next)) queue.push({ url: next, depth: depth + 1 });
              }
            }
          } finally {
            await page.close().catch(() => undefined);
          }
        }
      } finally {
        await desktop.close().catch(() => undefined);
      }
      summary.failedRequests = desktopState.failedRequests;
      summary.consoleErrors = desktopState.consoleErrors;

      if (summary.reachable && summary.finalUrl) {
        await opts.checkpoint?.();
        await opts.onProgress?.("Checking the mobile layout", 0.7);
        summary.mobile = await this.inspectMobile(browser, summary.finalUrl, guard, opts, screenshots);
      }
    });

    if (!summary.reachable && summary.error && !/does not resolve/.test(summary.error)) {
      // The browser gave up on the homepage. Ask over plain HTTP before calling the site broken:
      // many sites answer normally but stall or refuse automated browsers (bot protection, rate limits).
      const status = await this.linkStatus(startUrl);
      if (status !== null && status < 500) {
        summary.inspectionBlocked = true;
        summary.error =
          `The site answers normal requests (HTTP ${status}) but did not load in the inspection browser, ` +
          `so it is probably blocking or rate-limiting automated visits. Nothing was judged; try again later. (${summary.error})`;
      } else if (status !== null) {
        summary.httpStatus = status;
      }
    }

    if (pages.length) {
      summary.techStack = mergeTechnologies(techSightings);
      summary.technologies = summary.techStack.map(techLabel);
      const years = pages.map((p) => p.copyrightYear).filter((y): y is number => y !== null);
      summary.copyrightYear = years.length ? Math.max(...years) : null;
      await opts.checkpoint?.();
      await opts.onProgress?.("Checking links", 0.82);
      await this.checkLinks(pages, summary, opts.linkCheckLimit, allowed, unverified, statusKnown);
    }
    return { summary, pages, screenshots };
  }

  private newState(): ContextState {
    return { requests: 0, blocked: [], documentErrors: new Map(), documentBytes: 0, failedRequests: [], consoleErrors: [] };
  }

  /** Every request is checked against the SSRF guard; documents are fetched by our guarded client. */
  private async installGuards(ctx: BrowserContext, guard: HostVerdictCache, state: ContextState, timeoutMs: number) {
    await ctx.route("**/*", async (route) => {
      const req = route.request();
      const url = req.url();
      if (/^(data|blob|about):/i.test(url)) return route.continue();
      if (++state.requests > MAX_REQUESTS_PER_CONTEXT) return route.abort("blockedbyclient");
      const type = req.resourceType();
      if (type === "media" || type === "websocket" || type === "eventsource") return route.abort("blockedbyclient");
      const reason = await guard.check(url);
      if (reason) {
        state.blocked.push(url);
        if (type === "document") state.documentErrors.set(url, `Blocked: ${reason}`);
        return route.abort("blockedbyclient");
      }
      // Every GET — documents and sub-resources alike — is fetched by our guarded client, which
      // pins the socket to an address it has verified public. Letting Chromium fetch (route.continue)
      // would re-resolve the host itself, leaving a DNS-rebinding window between guard.check and connect.
      if (req.method() === "GET") {
        try {
          // One hop at a time: a 3xx is handed to the browser, whose next request comes back through here.
          const res = await safeRequest(url, {
            followRedirects: false,
            timeoutMs,
            maxBytes: MAX_DOCUMENT_BYTES,
            allowPrivate: this.guardOpts.allowPrivate,
            userAgent: req.headers()["user-agent"],
          });
          if (type === "document") state.documentBytes += res.raw.length;
          const headers: Record<string, string> = {};
          for (const [k, v] of Object.entries(res.headers)) {
            if (v === undefined || HOP_BY_HOP.has(k)) continue;
            headers[k] = Array.isArray(v) ? v.join("\n") : v;
          }
          return route.fulfill({ status: res.status, headers, body: res.raw });
        } catch (e) {
          if (type === "document") state.documentErrors.set(url, describeNetworkError(e));
          return route.abort("failed");
        }
      }
      // Non-GET (e.g. an XHR POST): the host's addresses were just verified public by guard.check, and a
      // cross-origin response is unreadable to the page under the same-origin policy, so continue is safe.
      return route.continue();
    });
    ctx.on("response", (res) => {
      const type = res.request().resourceType();
      if (res.status() >= 400 && ["image", "stylesheet", "script", "font"].includes(type) && state.failedRequests.length < 40) {
        state.failedRequests.push({ url: res.url().slice(0, 500), status: res.status(), resourceType: type });
      }
    });
    ctx.on("requestfailed", (req) => {
      const failure = req.failure()?.errorText ?? "";
      const type = req.resourceType();
      if (/BLOCKED_BY_CLIENT|ERR_ABORTED/i.test(failure) || type === "document") return;
      if (["image", "stylesheet", "script", "font"].includes(type) && state.failedRequests.length < 40) {
        state.failedRequests.push({ url: req.url().slice(0, 500), status: null, resourceType: type });
      }
    });
  }

  private async visit(page: Page, url: string, timeoutMs: number, state: ContextState) {
    const started = Date.now();
    try {
      const response = await page.goto(url, { waitUntil: "load", timeout: timeoutMs });
      await page.waitForLoadState("networkidle", { timeout: 2500 }).catch(() => undefined);
      const chain: string[] = [];
      let req: Request | null = response?.request() ?? null;
      while (req?.redirectedFrom()) {
        req = req.redirectedFrom();
        chain.unshift(req!.url());
      }
      const headers = response ? await response.allHeaders().catch(() => ({}) as Record<string, string>) : {};
      return { ok: true as const, status: response?.status() ?? null, loadMs: Date.now() - started, redirectChain: chain, headers, error: null };
    } catch (e) {
      const known = state.documentErrors.get(url);
      const message = known ?? (e as Error).message.split("\n")[0].slice(0, 300);
      return { ok: false as const, status: null, loadMs: null, redirectChain: [], headers: {} as Record<string, string>, error: `Could not load ${url}: ${message}` };
    }
  }

  private async timing(page: Page, state: ContextState): Promise<CrawlSummary["timing"]> {
    const t = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
      const resources = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
      return {
        ttfbMs: nav ? Math.round(nav.responseStart - nav.startTime) : null,
        domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd - nav.startTime) : null,
        loadMs: nav && nav.loadEventEnd > 0 ? Math.round(nav.loadEventEnd - nav.startTime) : null,
        requestCount: resources.length + 1,
        resourceBytes: Math.round(resources.reduce((sum, r) => sum + (r.transferSize || r.encodedBodySize || 0), 0)),
      };
    });
    return {
      ttfbMs: t.ttfbMs,
      domContentLoadedMs: t.domContentLoadedMs,
      loadMs: t.loadMs,
      requestCount: t.requestCount,
      transferBytes: t.resourceBytes + state.documentBytes,
    };
  }

  private async screenshot(page: Page, opts: CrawlOptions, name: string, kind: ScreenshotKind, maxHeight: number): Promise<CrawlScreenshot | null> {
    try {
      const dims = await page.evaluate(() => ({
        width: window.innerWidth,
        height: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0, window.innerHeight),
      }));
      const height = Math.min(dims.height, maxHeight);
      const file = `${name}.jpg`;
      const absolute = path.join(opts.output.absolute, file);
      await page.screenshot({
        path: absolute,
        type: "jpeg",
        quality: opts.screenshots.quality,
        fullPage: true,
        clip: { x: 0, y: 0, width: dims.width, height },
        scale: "css",
        animations: "disabled",
        timeout: 15000,
      });
      const stat = await fs.stat(absolute);
      return { kind, url: page.url(), filePath: path.posix.join(opts.output.relative, file), width: dims.width, height, bytes: stat.size };
    } catch (e) {
      this.logger.warn(`Screenshot failed for ${page.url()}: ${(e as Error).message.split("\n")[0]}`);
      return null;
    }
  }

  private async inspectMobile(
    browser: Parameters<Parameters<BrowserManager["withBrowser"]>[0]>[0],
    url: string,
    guard: HostVerdictCache,
    opts: CrawlOptions,
    screenshots: CrawlScreenshot[],
  ): Promise<CrawlSummary["mobile"]> {
    const state = this.newState();
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent: MOBILE_UA,
      acceptDownloads: false,
      serviceWorkers: "block",
    });
    await this.installGuards(ctx, guard, state, opts.timeoutMs);
    const page = await ctx.newPage();
    try {
      const visit = await this.visit(page, url, opts.timeoutMs, state);
      if (!visit.ok) return null;
      const metrics = await page.evaluate(() => {
        const vw = window.innerWidth;
        const overflow = Math.max(0, document.documentElement.scrollWidth - vw);
        let counted = 0;
        let small = 0;
        for (const el of Array.from(document.querySelectorAll("p, li, a, span, td, label")).slice(0, 800)) {
          if (!el.textContent?.trim() || el.children.length > 3) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          counted++;
          if (parseFloat(getComputedStyle(el).fontSize) < 12) small++;
        }
        return {
          hasViewportMeta: !!document.querySelector('meta[name="viewport" i]'),
          viewportWidthPx: vw,
          horizontalOverflowPx: Math.round(overflow),
          smallTextRatio: counted >= 10 ? Math.round((small / counted) * 100) / 100 : null,
        };
      });
      if (opts.screenshots.enabled && opts.screenshots.mobile) {
        const shot = await this.screenshot(page, opts, "mobile-home", "MOBILE", Math.round(opts.screenshots.maxHeight / 1.5));
        if (shot) screenshots.push(shot);
      }
      return metrics;
    } finally {
      await page.close().catch(() => undefined);
      await ctx.close().catch(() => undefined);
    }
  }

  private async fetchRobots(origin: string): Promise<RobotsRules | null> {
    try {
      const res = await safeRequest(`${origin}/robots.txt`, { timeoutMs: 8000, maxBytes: 256 * 1024, allowPrivate: this.guardOpts.allowPrivate });
      if (res.status !== 200 || !/text\/plain/i.test(String(res.headers["content-type"] ?? "text/plain"))) return null;
      return parseRobots(res.body);
    } catch {
      return null;
    }
  }

  private async probeHttpRedirect(start: URL): Promise<boolean | null> {
    try {
      const res = await safeRequest(`http://${start.host}/`, {
        followRedirects: false,
        method: "GET",
        timeoutMs: 8000,
        maxBytes: 64 * 1024,
        allowPrivate: this.guardOpts.allowPrivate,
      });
      if (res.status >= 300 && res.status < 400) return String(res.headers.location ?? "").startsWith("https:");
      return false;
    } catch {
      return null;
    }
  }

  /**
   * HEAD (falling back to GET) for internal links whose status isn't known yet, starting with pages the
   * browser failed to load. Only a real error status (404, 410, 5xx…) counts as broken; 401/403/429,
   * timeouts and network errors don't. `checkedLinks` counts only URLs whose status was actually seen.
   */
  private async checkLinks(
    pages: CrawledPage[],
    summary: CrawlSummary,
    limit: number,
    allowed: (url: string) => boolean,
    unverified: { url: string; foundOn: string }[] = [],
    statusKnown = new Set<string>(),
  ) {
    for (const p of pages) statusKnown.add(p.url);
    const targets: { url: string; foundOn: string }[] = [];
    const seen = new Set([...statusKnown, ...summary.brokenLinks.map((b) => b.url)]);
    const add = (url: string, foundOn: string) => {
      if (seen.has(url)) return;
      seen.add(url);
      targets.push({ url, foundOn });
    };
    for (const u of unverified) add(u.url, u.foundOn);
    for (const page of pages) {
      for (const link of page.links.internal) {
        if (!allowed(link)) continue; // robots.txt applies to link checks too
        if (/\.(jpe?g|png|gif|webp|svg|mp4|zip)$/i.test(link)) continue;
        add(link, page.url);
      }
    }
    // Browser failures are always re-checked, even past the limit: they were going to be reported otherwise.
    const batch = targets.slice(0, Math.max(limit, unverified.length));
    let index = 0;
    const worker = async () => {
      while (index < batch.length) {
        const target = batch[index++];
        const status = await this.linkStatus(target.url);
        if (status === null) continue;
        statusKnown.add(target.url);
        if (isBrokenStatus(status)) summary.brokenLinks.push({ url: target.url, status, foundOn: target.foundOn });
      }
    };
    if (batch.length) await Promise.all([worker(), worker(), worker()]);
    summary.checkedLinks = statusKnown.size;
  }

  private async linkStatus(url: string): Promise<number | null> {
    const base = { timeoutMs: 8000, maxRedirects: 5, allowPrivate: this.guardOpts.allowPrivate };
    try {
      const head = await safeRequest(url, { ...base, method: "HEAD", maxBytes: 1024 });
      if (![405, 403, 501].includes(head.status)) return head.status;
      const get = await safeRequest(url, { ...base, method: "GET", maxBytes: 64 * 1024 });
      return get.status;
    } catch {
      return null; // timeouts and network errors are not proof of a broken link
    }
  }
}

function describeNetworkError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  switch (err.code) {
    case "ENOTFOUND":
      return "the domain does not resolve";
    case "ECONNREFUSED":
      return "the server refused the connection";
    case "CERT_HAS_EXPIRED":
      return "the SSL certificate has expired";
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return "the SSL certificate does not match the domain";
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
      return "the SSL certificate is self-signed";
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
      return "the SSL certificate chain is incomplete";
    default:
      return err.message?.slice(0, 200) ?? "network error";
  }
}
