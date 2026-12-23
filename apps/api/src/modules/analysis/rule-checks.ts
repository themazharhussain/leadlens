import type { CrawlSummary, DetectedTechnology, IssueCategory, ServiceType, Severity } from "@leadlens/shared";
import type { CrawledPage } from "../crawler/crawler.service.js";

/**
 * Deterministic findings computed from crawl measurements. Each one quotes the measurement
 * it is based on, so nothing here is a guess. Claude adds judgement-based findings on top.
 */
export interface RuleIssue {
  code: string;
  title: string;
  description: string;
  category: IssueCategory;
  severity: Severity;
  evidence: string;
  evidenceUrl: string | null;
  recommendation: string;
  suggestedService: ServiceType | null;
  confidence: number;
  screenshotKind?: "DESKTOP" | "MOBILE";
}

export interface RuleContext {
  business: { name: string; industry: string | null; category: string | null; email: string | null; phone: string | null };
  websiteUrl: string | null;
  summary: CrawlSummary | null;
  pages: CrawledPage[];
  now?: Date;
}

const BOOKING_INDUSTRIES =
  /restaurant|cafe|café|bistro|bar\b|pub\b|salon|spa\b|barber|beauty|nail|hair|clinic|dental|dentist|doctor|medical|physio|chiropract|therap|massage|gym|fitness|yoga|pilates|studio|hotel|guest ?house|b&b|bed and breakfast|hostel|tutor|lesson|driving school|vet|veterinar|grooming|photograph|consult|lawyer|solicitor|accountant|garage|mechanic|car wash|cleaning|plumb|electric|tattoo|optician|optometr/i;
const RETAIL_INDUSTRIES =
  /retail|shop|store|boutique|florist|bakery|butcher|deli|clothing|fashion|apparel|jewel|furniture|hardware|gift|bookshop|book store|toy|cosmetic|wine|liquor|grocery|supermarket|pharmacy|chemist|bike|bicycle|pet shop|garden centre|nursery|electronics|wholesale|e-?commerce|manufactur/i;
const SUPPORT_HEAVY = /clinic|dental|medical|hotel|travel|insurance|estate agent|real estate|property|letting|school|college|university|legal|law|solicitor|accountant|software|saas|telecom|utility|logistics|courier/i;

const pct = (n: number) => `${Math.round(n * 100)}%`;
const kb = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`);

export function runRuleChecks(ctx: RuleContext): RuleIssue[] {
  const issues: RuleIssue[] = [];
  const industryText = [ctx.business.industry, ctx.business.category].filter(Boolean).join(" ");
  const { summary, pages } = ctx;

  // ---------------------------------------------------------------- no website at all
  if (!ctx.websiteUrl) {
    issues.push({
      code: "no-website",
      title: "No website found for this business",
      description: `${ctx.business.name} has no website on record, so customers searching online cannot find its services, opening hours or contact details on a site it controls.`,
      category: "FUNCTIONALITY",
      severity: "CRITICAL",
      evidence: "The business record has no website URL or domain from any discovery source or manual entry.",
      evidenceUrl: null,
      recommendation: "Build a fast, mobile-friendly website with services, location, opening hours and a contact or enquiry form.",
      suggestedService: "WEBSITE_DEVELOPMENT",
      confidence: 0.75,
    });
    return issues;
  }

  if (!summary) return issues;
  const home = pages[0] ?? null;
  const homeUrl = summary.finalUrl ?? summary.startUrl;

  // ---------------------------------------------------------------- reachability
  if (!summary.robotsAllowed) return issues; // the owner asked not to be crawled: no findings
  if (summary.inspectionBlocked) return issues; // the site is up but refused our browser: nothing to judge

  if (!summary.reachable || !home) {
    const dns = /does not resolve/.test(summary.error ?? "");
    issues.push({
      code: dns ? "domain-not-resolving" : "site-unreachable",
      title: dns ? "Website domain does not work" : "Website could not be loaded",
      description: dns
        ? "The domain on record does not resolve, so visitors typing it see an error instead of the business."
        : "The website failed to load during inspection, so visitors may see an error page.",
      category: "TECHNICAL",
      severity: "CRITICAL",
      evidence: summary.error ?? "The page did not load.",
      evidenceUrl: summary.startUrl,
      recommendation: dns ? "Renew or reconfigure the domain and put a working website on it." : "Fix hosting so the site loads reliably, and monitor uptime.",
      suggestedService: dns ? "WEBSITE_DEVELOPMENT" : "WEBSITE_MAINTENANCE",
      confidence: 0.85,
    });
    return issues;
  }

  if (summary.httpStatus !== null && summary.httpStatus >= 400) {
    issues.push({
      code: "homepage-error-status",
      title: `Homepage returns HTTP ${summary.httpStatus}`,
      description: "The homepage answers with an error status code, which search engines and some browsers treat as a broken page.",
      category: "TECHNICAL",
      severity: "HIGH",
      evidence: `GET ${homeUrl} returned status ${summary.httpStatus}.`,
      evidenceUrl: homeUrl,
      recommendation: "Make the homepage return 200 OK.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.9,
    });
  }

  // ---------------------------------------------------------------- security
  if (!summary.https) {
    issues.push({
      code: "no-https",
      title: "Website does not use HTTPS",
      description: "Browsers mark sites without HTTPS as \"Not secure\", which puts visitors off and hurts search ranking.",
      category: "SECURITY",
      severity: "HIGH",
      evidence: summary.sslError
        ? `HTTPS failed (${summary.sslError.replace(/^Could not load [^:]+: /, "")}); the site only loaded over plain HTTP at ${homeUrl}.`
        : `The site was served over plain HTTP at ${homeUrl}.`,
      evidenceUrl: homeUrl,
      recommendation: "Install a valid SSL certificate and redirect all HTTP traffic to HTTPS.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.9,
    });
  } else if (summary.httpRedirectsToHttps === false) {
    issues.push({
      code: "http-not-redirected",
      title: "HTTP version is not redirected to HTTPS",
      description: "Visitors who type the address without https:// stay on an insecure connection.",
      category: "SECURITY",
      severity: "MEDIUM",
      evidence: `http://${new URL(homeUrl).host}/ answered without redirecting to https://.`,
      evidenceUrl: `http://${new URL(homeUrl).host}/`,
      recommendation: "Add a permanent (301) redirect from HTTP to HTTPS.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.8,
    });
  }

  // ---------------------------------------------------------------- metadata / SEO
  const missingTitle = pages.filter((p) => !p.title);
  if (missingTitle.length) {
    issues.push({
      code: "missing-title",
      title: "Pages without a title",
      description: "The page title is what appears in search results and browser tabs; without it the page looks unfinished in Google.",
      category: "SEO",
      severity: missingTitle.some((p) => p.url === home.url) ? "MEDIUM" : "LOW",
      evidence: `${missingTitle.length} of ${pages.length} inspected pages have no <title>: ${missingTitle.slice(0, 3).map((p) => p.url).join(", ")}`,
      evidenceUrl: missingTitle[0].url,
      recommendation: "Give every page a unique, descriptive title.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.95,
    });
  }
  const missingDesc = pages.filter((p) => !p.metaDescription);
  if (missingDesc.length) {
    issues.push({
      code: "missing-meta-description",
      title: "Missing meta descriptions",
      description: "Without a meta description, search engines pick random text for the result snippet, lowering click-through.",
      category: "SEO",
      severity: "LOW",
      evidence: `${missingDesc.length} of ${pages.length} inspected pages have no meta description (including ${missingDesc[0].url}).`,
      evidenceUrl: missingDesc[0].url,
      recommendation: "Write a short, compelling meta description for each key page.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.95,
    });
  }
  if (home.headings.h1.length === 0) {
    issues.push({
      code: "missing-h1",
      title: "Homepage has no main heading",
      description: "There is no H1 heading telling visitors and search engines what the business does.",
      category: "SEO",
      severity: "LOW",
      evidence: `No <h1> element found on ${home.url}.`,
      evidenceUrl: home.url,
      recommendation: "Add one clear H1 that states what the business offers and where.",
      suggestedService: "WEBSITE_REDESIGN",
      confidence: 0.85,
    });
  }

  // ---------------------------------------------------------------- mobile
  const mobile = summary.mobile;
  if (!home.hasViewportMeta) {
    issues.push({
      code: "no-viewport-meta",
      title: "Site is not set up for mobile screens",
      description: "There is no viewport meta tag, so phones render the desktop layout zoomed out and text is tiny.",
      category: "MOBILE",
      severity: "HIGH",
      evidence: `No <meta name="viewport"> tag on ${home.url}.`,
      evidenceUrl: home.url,
      recommendation: "Rebuild the layout responsively with a proper viewport tag.",
      suggestedService: "WEBSITE_REDESIGN",
      confidence: 0.9,
      screenshotKind: "MOBILE",
    });
  }
  if (mobile && mobile.horizontalOverflowPx > 20) {
    issues.push({
      code: "mobile-horizontal-scroll",
      title: "Page is wider than a phone screen",
      description: "On a phone the page scrolls sideways, which makes it awkward to read and use.",
      category: "MOBILE",
      severity: mobile.horizontalOverflowPx > 120 ? "HIGH" : "MEDIUM",
      evidence: `On a 390px-wide phone (layout width ${mobile.viewportWidthPx ?? 390}px) the page content is ${(mobile.viewportWidthPx ?? 390) + mobile.horizontalOverflowPx}px wide (${mobile.horizontalOverflowPx}px of sideways scroll).`,
      evidenceUrl: homeUrl,
      recommendation: "Fix the elements that overflow and make the layout fully responsive.",
      suggestedService: "WEBSITE_REDESIGN",
      confidence: 0.85,
      screenshotKind: "MOBILE",
    });
  }
  if (mobile?.smallTextRatio != null && mobile.smallTextRatio >= 0.3) {
    issues.push({
      code: "mobile-small-text",
      title: "Much of the text is too small on phones",
      description: "A large share of text renders below 12px on a phone, which is hard to read without zooming.",
      category: "MOBILE",
      severity: "MEDIUM",
      evidence: `${pct(mobile.smallTextRatio)} of sampled text elements render below 12px at a 390px-wide viewport.`,
      evidenceUrl: homeUrl,
      recommendation: "Use a mobile type scale with body text of at least 16px.",
      suggestedService: "WEBSITE_REDESIGN",
      confidence: 0.75,
      screenshotKind: "MOBILE",
    });
  }

  // ---------------------------------------------------------------- performance (measured, one run)
  const timing = summary.timing;
  if (timing?.loadMs != null && timing.loadMs > 4000) {
    issues.push({
      code: "slow-load",
      title: "Homepage loads slowly",
      description: "The homepage took several seconds to finish loading in our test, and slow pages lose visitors before they see anything.",
      category: "PERFORMANCE",
      severity: timing.loadMs > 8000 ? "HIGH" : "MEDIUM",
      evidence: `Measured once from this computer: load event at ${(timing.loadMs / 1000).toFixed(1)} s, ${timing.requestCount} requests, ${kb(timing.transferBytes)} transferred.`,
      evidenceUrl: homeUrl,
      recommendation: "Compress images, remove unused scripts, and use caching or a CDN.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.6,
    });
  }
  if (timing && timing.transferBytes > 5 * 1024 * 1024) {
    issues.push({
      code: "heavy-page",
      title: "Homepage is very heavy",
      description: "The homepage downloads a lot of data, which is slow and costly on mobile connections.",
      category: "PERFORMANCE",
      severity: timing.transferBytes > 10 * 1024 * 1024 ? "HIGH" : "MEDIUM",
      evidence: `The homepage transferred ${kb(timing.transferBytes)} across ${timing.requestCount} requests.`,
      evidenceUrl: homeUrl,
      recommendation: "Resize and compress images (WebP/AVIF) and lazy-load content below the fold.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.8,
    });
  }

  // ---------------------------------------------------------------- broken things
  if (summary.brokenLinks.length) {
    const list = summary.brokenLinks.slice(0, 5).map((b) => `${b.url} (${b.status ?? "failed to load"})`).join("; ");
    issues.push({
      code: "broken-links",
      title: `${summary.brokenLinks.length} broken internal link${summary.brokenLinks.length > 1 ? "s" : ""}`,
      description: "Links on the site lead to error pages, which frustrates visitors and signals neglect.",
      category: "TECHNICAL",
      severity: summary.brokenLinks.length >= 5 ? "HIGH" : "MEDIUM",
      evidence: `Checked ${summary.checkedLinks} internal links. Broken: ${list}`,
      evidenceUrl: summary.brokenLinks[0].foundOn,
      recommendation: "Fix or remove the broken links and set up redirects for moved pages.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.9,
    });
  }
  const brokenImages = summary.failedRequests.filter((r) => r.resourceType === "image");
  if (brokenImages.length) {
    issues.push({
      code: "broken-images",
      title: `${brokenImages.length} image${brokenImages.length > 1 ? "s" : ""} failed to load`,
      description: "Some images on the site are missing, leaving empty boxes or broken-image icons.",
      category: "TECHNICAL",
      severity: brokenImages.length >= 3 ? "MEDIUM" : "LOW",
      evidence: `Failed image requests: ${brokenImages.slice(0, 4).map((r) => `${r.url} (${r.status ?? "network error"})`).join("; ")}`,
      evidenceUrl: homeUrl,
      recommendation: "Restore or replace the missing images.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.85,
      screenshotKind: "DESKTOP",
    });
  }
  const brokenAssets = summary.failedRequests.filter((r) => r.resourceType !== "image");
  if (brokenAssets.length) {
    issues.push({
      code: "broken-assets",
      title: "Scripts or styles fail to load",
      description: "Some of the site's code files fail to load, which can break layout or features.",
      category: "TECHNICAL",
      severity: "MEDIUM",
      evidence: `Failed requests: ${brokenAssets.slice(0, 4).map((r) => `${r.resourceType} ${r.url} (${r.status ?? "network error"})`).join("; ")}`,
      evidenceUrl: homeUrl,
      recommendation: "Remove or fix references to missing scripts and stylesheets.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.8,
    });
  }
  if (summary.consoleErrors.length >= 3) {
    issues.push({
      code: "console-errors",
      title: "JavaScript errors on the homepage",
      description: "The browser reported several script errors while loading the site, which can break interactive features.",
      category: "TECHNICAL",
      severity: "LOW",
      evidence: `${summary.consoleErrors.length} console errors, e.g. "${summary.consoleErrors[0].slice(0, 160)}"`,
      evidenceUrl: homeUrl,
      recommendation: "Fix the script errors and remove unused third-party code.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.7,
    });
  }

  // ---------------------------------------------------------------- content & age
  const allImages = pages.flatMap((p) => p.images);
  const noAlt = allImages.filter((i) => !i.alt);
  if (allImages.length >= 5 && noAlt.length / allImages.length >= 0.5) {
    issues.push({
      code: "images-missing-alt",
      title: "Most images have no alt text",
      description: "Images without alt text are invisible to screen readers and to image search.",
      category: "CONTENT",
      severity: "LOW",
      evidence: `${noAlt.length} of ${allImages.length} images on the inspected pages have empty or missing alt attributes.`,
      evidenceUrl: home.url,
      recommendation: "Add short, descriptive alt text to meaningful images.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.9,
    });
  }
  const year = (ctx.now ?? new Date()).getFullYear();
  if (summary.copyrightYear && summary.copyrightYear <= year - 2) {
    issues.push({
      code: "outdated-copyright",
      title: `Copyright notice says ${summary.copyrightYear}`,
      description: "An old copyright year suggests the site has not been updated for a long time, which lowers visitor trust.",
      category: "DESIGN",
      severity: summary.copyrightYear <= year - 4 ? "MEDIUM" : "LOW",
      evidence: `The footer copyright notice shows ${summary.copyrightYear} (current year: ${year}).`,
      evidenceUrl: home.url,
      recommendation: "Refresh the site's content and design, and keep it maintained.",
      suggestedService: "WEBSITE_REDESIGN",
      confidence: 0.6,
    });
  }
  const outdated = [...new Set(pages.flatMap((p) => p.outdatedMarkup))];
  const oldJquery = summary.technologies.map((t) => t.match(/^jQuery (\d+)\.(\d+)/)).find((m) => m && (Number(m[1]) < 2 || (Number(m[1]) === 2 && Number(m[2]) < 2)));
  const stack = summary.techStack ?? [];
  const tech = (name: string) => stack.find((t) => t.name === name);
  const oldFrontend: string[] = [];
  const angularJs = tech("AngularJS");
  if (angularJs) oldFrontend.push("AngularJS (official support ended in January 2022)");
  const bootstrap = tech("Bootstrap");
  if (bootstrap?.version && Number(bootstrap.version.split(".")[0]) < 4) oldFrontend.push(`Bootstrap ${bootstrap.version} (version 3 support ended in July 2019)`);
  if (outdated.length || oldJquery || oldFrontend.length) {
    const parts = [...outdated, ...(oldJquery ? [`jQuery ${oldJquery[1]}.${oldJquery[2]} (released before 2016)`] : []), ...oldFrontend];
    issues.push({
      code: "outdated-technology",
      title: "Built with outdated web technology",
      description: "The site uses markup or libraries from an older generation of the web, which is harder to maintain and often insecure.",
      category: "DESIGN",
      severity: outdated.some((o) => /Flash|frameset/.test(o)) ? "HIGH" : "MEDIUM",
      evidence: `Found: ${parts.join(", ")}.`,
      evidenceUrl: home.url,
      recommendation: "Rebuild the site on a modern, maintained stack.",
      suggestedService: "WEBSITE_REDESIGN",
      confidence: 0.8,
      screenshotKind: "DESKTOP",
    });
  }
  const unsupported = unsupportedSoftware(stack, ctx.now ?? new Date());
  if (unsupported.length) {
    issues.push({
      code: "unsupported-software",
      title: "Runs software that no longer gets security updates",
      description: "Parts of the site's software are past the end of their security support, so newly found vulnerabilities in them are not fixed.",
      category: "SECURITY",
      severity: unsupported.some((u) => u.serious) ? "HIGH" : "MEDIUM",
      evidence: unsupported.map((u) => `${u.text} [${u.evidence}]`).join("; ") + ".",
      evidenceUrl: home.url,
      recommendation: "Update the server and CMS to supported versions, and keep them on a maintenance schedule.",
      suggestedService: "WEBSITE_MAINTENANCE",
      confidence: 0.85,
    });
  }
  if (home.wordCount < 80) {
    issues.push({
      code: "thin-homepage",
      title: "Homepage has very little content",
      description: "The homepage says very little about the business, so visitors and search engines can't tell what it offers.",
      category: "CONTENT",
      severity: "MEDIUM",
      evidence: `The homepage has about ${home.wordCount} words of visible text.`,
      evidenceUrl: home.url,
      recommendation: "Add clear copy covering services, location, proof (reviews) and a call to action.",
      suggestedService: "WEBSITE_REDESIGN",
      confidence: 0.7,
      screenshotKind: "DESKTOP",
    });
  }

  // ---------------------------------------------------------------- business functionality
  const any = (key: keyof CrawledPage["signals"]) => pages.some((p) => p.signals[key] === true);
  const emails = new Set(pages.flatMap((p) => p.contacts.emails));
  const phones = new Set(pages.flatMap((p) => p.contacts.phones));
  const pageList = `${pages.length} inspected page${pages.length > 1 ? "s" : ""}`;

  if (!any("contactForm") && emails.size === 0 && phones.size === 0) {
    issues.push({
      code: "no-contact-method",
      title: "No way to contact the business on the site",
      description: "No contact form, email link or phone link was found, so interested visitors have no easy way to get in touch.",
      category: "FUNCTIONALITY",
      severity: "HIGH",
      evidence: `No contact form, mailto: link, tel: link or email address found on ${pageList}.`,
      evidenceUrl: home.url,
      recommendation: "Add a contact page with an enquiry form, click-to-call and click-to-email links.",
      suggestedService: "LEAD_GENERATION",
      confidence: 0.75,
    });
  } else if (!any("contactForm")) {
    issues.push({
      code: "no-contact-form",
      title: "No enquiry form",
      description: "Visitors must call or email; an enquiry form captures leads who prefer not to, and records them automatically.",
      category: "FUNCTIONALITY",
      severity: "LOW",
      evidence: `No form with an email or message field found on ${pageList}.`,
      evidenceUrl: home.url,
      recommendation: "Add an enquiry form connected to email or a CRM.",
      suggestedService: "LEAD_GENERATION",
      confidence: 0.7,
    });
  }

  if (BOOKING_INDUSTRIES.test(industryText) && !any("booking")) {
    issues.push({
      code: "no-online-booking",
      title: "No online booking",
      description: `Customers of a ${ctx.business.industry ?? ctx.business.category ?? "business like this"} usually expect to book online, but the site has no booking option.`,
      category: "FUNCTIONALITY",
      severity: "MEDIUM",
      evidence: `No booking widget, booking link or "book now" call to action found on ${pageList}.`,
      evidenceUrl: home.url,
      recommendation: "Add online booking with confirmations and reminders.",
      suggestedService: "BOOKING_SYSTEM",
      confidence: 0.65,
    });
  }
  if (RETAIL_INDUSTRIES.test(industryText) && !any("ecommerce")) {
    issues.push({
      code: "no-online-shop",
      title: "No online shop",
      description: "The business sells products but the site has no way to buy online.",
      category: "FUNCTIONALITY",
      severity: "MEDIUM",
      evidence: `No cart, checkout or e-commerce platform detected on ${pageList}.`,
      evidenceUrl: home.url,
      recommendation: "Add an online store with secure checkout and stock management.",
      suggestedService: "ECOMMERCE",
      confidence: 0.6,
    });
  }
  if (SUPPORT_HEAVY.test(industryText) && !any("liveChat")) {
    issues.push({
      code: "no-chat-support",
      title: "No instant support channel",
      description: "Customers in this sector often have questions before buying; there is no chat or instant-answer option on the site.",
      category: "FUNCTIONALITY",
      severity: "LOW",
      evidence: `No live chat or chatbot script detected on ${pageList}.`,
      evidenceUrl: home.url,
      recommendation: "Add an AI assistant trained on the business's FAQs that hands complex questions to staff.",
      suggestedService: "AI_CHATBOT",
      confidence: 0.5,
    });
  }

  return issues;
}

/** End of PHP security support per php.net/supported-versions (the day after the listed date it is unsupported). */
const PHP_SECURITY_END: Record<string, string> = { "8.0": "2023-11-26", "8.1": "2025-12-31", "8.2": "2026-12-31", "8.3": "2027-12-31", "8.4": "2028-12-31" };

/** Detected software versions that are past their security support. Only versions actually seen on the site are judged. */
export function unsupportedSoftware(stack: DetectedTechnology[], now: Date): { text: string; evidence: string; serious: boolean }[] {
  const out: { text: string; evidence: string; serious: boolean }[] = [];
  const php = stack.find((t) => t.name === "PHP" && t.version);
  if (php?.version) {
    const [major, minor = "0"] = php.version.split(".");
    const branch = `${major}.${minor}`;
    const end = PHP_SECURITY_END[branch];
    if (Number(major) < 8) out.push({ text: `PHP ${php.version} (PHP ${major}.x security support has ended)`, evidence: php.evidence, serious: true });
    else if (end && now > new Date(`${end}T23:59:59Z`)) out.push({ text: `PHP ${php.version} (security support for ${branch} ended on ${end})`, evidence: php.evidence, serious: false });
  }
  const wp = stack.find((t) => t.name === "WordPress" && t.version);
  if (wp?.version && Number(wp.version.split(".")[0]) < 6) {
    out.push({ text: `WordPress ${wp.version} (released before 2022; current releases are 6.x)`, evidence: wp.evidence, serious: Number(wp.version.split(".")[0]) < 5 });
  }
  const joomla = stack.find((t) => t.name === "Joomla" && t.version);
  if (joomla?.version && Number(joomla.version.split(".")[0]) < 4) {
    out.push({ text: `Joomla ${joomla.version} (Joomla 3 and older are end of life; Joomla 3 ended in August 2023)`, evidence: joomla.evidence, serious: true });
  }
  const drupal = stack.find((t) => t.name === "Drupal" && t.version);
  if (drupal?.version && Number(drupal.version.split(".")[0]) <= 9) {
    out.push({ text: `Drupal ${drupal.version} (Drupal ${drupal.version.split(".")[0]} has reached end of life)`, evidence: drupal.evidence, serious: true });
  }
  return out;
}
