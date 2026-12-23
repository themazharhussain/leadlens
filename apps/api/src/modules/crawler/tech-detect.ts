import type { DetectedTechnology, TechCategory } from "@leadlens/shared";

/**
 * Technology detection. Every result is backed by something observed on the site (a response header,
 * a cookie name, markup, a script URL or a marker the running page exposes) and carries that evidence.
 * Nothing is guessed: if no fingerprint matches, nothing is reported.
 */

/** Markers read from the running page in the inspection browser (see RUNTIME_PROBE). */
export interface RuntimeSignals {
  react: boolean;
  reactVersion: string | null;
  nextData: boolean;
  nextVersion: string | null;
  nuxt: boolean;
  vue: boolean;
  vueVersion: string | null;
  angularVersion: string | null;
  angularJs: boolean;
  svelte: boolean;
  gatsby: boolean;
  remix: boolean;
  astro: boolean;
  alpine: boolean;
  jqueryVersion: string | null;
}

export interface TechInput {
  html: string;
  /** Lower-cased response headers of the document; multiple values joined by "\n". */
  headers?: Record<string, string>;
  runtime?: RuntimeSignals | null;
}

const short = (s: string, n = 90) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const VERSION = String.raw`(\d+(?:\.\d+){0,3})`;

type Rule = { name: string; category: TechCategory; html?: RegExp; version?: RegExp; evidence: string };

/** Fingerprints found in the page source. `version` (optional) captures the version in group 1. */
const HTML_RULES: Rule[] = [
  // CMS
  { name: "WordPress", category: "CMS", html: /\/wp-(content|includes)\//i, evidence: "Page loads files from /wp-content/ or /wp-includes/" },
  { name: "Drupal", category: "CMS", html: /drupal-settings-json|Drupal\.settings|\/sites\/(default|all)\/files\//i, evidence: "Drupal settings or /sites/default/files/ paths in the page" },
  { name: "Joomla", category: "CMS", html: /\/media\/(jui|system)\/js\/|\/components\/com_[a-z]+\//i, evidence: "Joomla /media/jui/ or /components/com_* paths in the page" },
  // Site builders
  { name: "Wix", category: "SITE_BUILDER", html: /static\.wixstatic\.com|static\.parastorage\.com/i, evidence: "Assets served from Wix's static.wixstatic.com / parastorage.com" },
  { name: "Squarespace", category: "SITE_BUILDER", html: /static1\.squarespace\.com|squarespace-cdn\.com/i, evidence: "Assets served from Squarespace's CDN" },
  { name: "Webflow", category: "SITE_BUILDER", html: /data-wf-(page|site)=|assets\.website-files\.com|uploads-ssl\.webflow\.com/i, evidence: "Webflow data-wf-* attributes or website-files.com assets" },
  { name: "GoDaddy Website Builder", category: "SITE_BUILDER", html: /img\d*\.wsimg\.com\/(isteam|blobby)/i, evidence: "Images served from GoDaddy's wsimg.com builder CDN" },
  { name: "Weebly", category: "SITE_BUILDER", html: /editmysite\.com|weebly\.com\/weebly\//i, evidence: "Assets served from Weebly (editmysite.com)" },
  { name: "Jimdo", category: "SITE_BUILDER", html: /jimstatic\.com|jimdo(cdn|site)?\.com/i, evidence: "Assets served from Jimdo" },
  { name: "Duda", category: "SITE_BUILDER", html: /\.cdn-website\.com/i, evidence: "Assets served from Duda's cdn-website.com" },
  { name: "Framer", category: "SITE_BUILDER", html: /framerusercontent\.com|data-framer-/i, evidence: "Framer attributes or framerusercontent.com assets" },
  { name: "Hostinger Website Builder", category: "SITE_BUILDER", html: /zyrosite\.com|assets\.zyrosite/i, evidence: "Assets served from Hostinger's zyrosite.com builder" },
  // E-commerce
  { name: "Shopify", category: "ECOMMERCE", html: /cdn\.shopify\.com|Shopify\.theme/i, evidence: "Shopify CDN (cdn.shopify.com) or Shopify theme script" },
  { name: "WooCommerce", category: "ECOMMERCE", html: /\/plugins\/woocommerce\/|wc-ajax=|woocommerce-(page|cart|no-js)/i, evidence: "WooCommerce plugin files or classes" },
  { name: "Magento", category: "ECOMMERCE", html: /Mage\.Cookies|\/static\/version\d+\/frontend\/|mage\/cookies/i, evidence: "Magento static paths or Mage scripts" },
  { name: "BigCommerce", category: "ECOMMERCE", html: /cdn\d*\.bigcommerce\.com/i, evidence: "Assets served from BigCommerce's CDN" },
  { name: "PrestaShop", category: "ECOMMERCE", html: /var prestashop\s*=|\/modules\/ps_[a-z]+\//i, evidence: "PrestaShop script variable or ps_* modules" },
  { name: "OpenCart", category: "ECOMMERCE", html: /route=common\/home|catalog\/view\/theme\//i, evidence: "OpenCart catalog/view/theme paths" },
  { name: "Ecwid", category: "ECOMMERCE", html: /app\.ecwid\.com/i, evidence: "Ecwid store script (app.ecwid.com)" },
  // Page builders (usually on WordPress)
  { name: "Elementor", category: "PAGE_BUILDER", html: /\/plugins\/elementor\/|class="[^"]*elementor-/i, evidence: "Elementor plugin files or elementor-* classes" },
  { name: "Divi", category: "PAGE_BUILDER", html: /\/themes\/Divi\/|et_pb_/i, evidence: "Divi theme files or et_pb_* classes" },
  { name: "WPBakery", category: "PAGE_BUILDER", html: /\/plugins\/js_composer\/|class="[^"]*vc_row/i, evidence: "WPBakery (js_composer) files or vc_row classes" },
  { name: "Beaver Builder", category: "PAGE_BUILDER", html: /\/plugins\/bb-plugin\/|class="[^"]*fl-builder/i, evidence: "Beaver Builder files or fl-builder classes" },
  // Frontend frameworks (markup-visible ones; React/Vue are mostly confirmed at runtime)
  { name: "Next.js", category: "FRONTEND_FRAMEWORK", html: /\/_next\/static\/|id="__NEXT_DATA__"/i, evidence: "Scripts served from /_next/static/" },
  { name: "Nuxt", category: "FRONTEND_FRAMEWORK", html: /\/_nuxt\/|id="__nuxt"/i, evidence: "Scripts served from /_nuxt/" },
  { name: "Gatsby", category: "FRONTEND_FRAMEWORK", html: /id="___gatsby"/i, evidence: 'Gatsby root element (id="___gatsby")' },
  { name: "Angular", category: "FRONTEND_FRAMEWORK", html: /\sng-version="/i, version: new RegExp(`ng-version="${VERSION}`, "i"), evidence: "ng-version attribute in the page" },
  { name: "AngularJS", category: "FRONTEND_FRAMEWORK", html: /\sng-app(=|\s|>)/i, evidence: "AngularJS ng-app attribute in the page" },
  { name: "Vue.js", category: "FRONTEND_FRAMEWORK", html: /\sdata-v-[0-9a-f]{8}[\s=>]|\sdata-v-app[\s=>]/i, evidence: "Vue scoped-style data-v-* attributes in the page" },
  { name: "SvelteKit", category: "FRONTEND_FRAMEWORK", html: /data-sveltekit-|__sveltekit_/i, evidence: "SvelteKit data-sveltekit-* attributes" },
  { name: "Astro", category: "FRONTEND_FRAMEWORK", html: /<astro-island/i, evidence: "Astro <astro-island> elements" },
  { name: "Alpine.js", category: "FRONTEND_FRAMEWORK", html: /alpinejs/i, evidence: "Alpine.js script" },
  // Backend markers in the markup
  { name: "ASP.NET", category: "BACKEND", html: /id="__VIEWSTATE"/i, evidence: "ASP.NET __VIEWSTATE form field" },
  { name: "Django", category: "BACKEND", html: /name="csrfmiddlewaretoken"/i, evidence: "Django csrfmiddlewaretoken form field" },
  { name: "Ruby on Rails", category: "BACKEND", html: /name="csrf-param"\s+content="authenticity_token"/i, evidence: "Rails csrf-param authenticity_token meta tag" },
  { name: "PHP", category: "BACKEND", html: /href="[^"#?]+\.php(\?[^"]*)?"/i, evidence: "Links to .php pages" },
  // Libraries
  { name: "Bootstrap", category: "UI_LIBRARY", html: /bootstrap(\.bundle)?(\.min)?\.(css|js)/i, version: new RegExp(`bootstrap(?:@|/|-)v?${VERSION}`, "i"), evidence: "Bootstrap stylesheet or script" },
  { name: "Tailwind CSS", category: "UI_LIBRARY", html: /cdn\.tailwindcss\.com|tailwind(css)?(\.min)?\.css/i, evidence: "Tailwind CSS stylesheet or CDN script" },
  { name: "Font Awesome", category: "UI_LIBRARY", html: /font-?awesome|kit\.fontawesome\.com/i, evidence: "Font Awesome stylesheet or kit" },
  // Analytics and tags
  { name: "Google Tag Manager", category: "ANALYTICS", html: /googletagmanager\.com\/gtm\.js/i, evidence: "Google Tag Manager script (gtm.js)" },
  { name: "Google Analytics", category: "ANALYTICS", html: /googletagmanager\.com\/gtag\/js|google-analytics\.com\/(analytics|ga)\.js/i, evidence: "Google Analytics (gtag.js / analytics.js) script" },
  { name: "Meta Pixel", category: "ANALYTICS", html: /connect\.facebook\.net\/[^"']*\/fbevents\.js/i, evidence: "Meta (Facebook) Pixel script (fbevents.js)" },
  { name: "Hotjar", category: "ANALYTICS", html: /static\.hotjar\.com/i, evidence: "Hotjar script" },
  { name: "Microsoft Clarity", category: "ANALYTICS", html: /www\.clarity\.ms\/tag/i, evidence: "Microsoft Clarity script" },
  { name: "Google reCAPTCHA", category: "OTHER", html: /google\.com\/recaptcha|recaptcha\/api\.js/i, evidence: "Google reCAPTCHA script" },
  { name: "Cookiebot", category: "OTHER", html: /consent\.cookiebot\.com/i, evidence: "Cookiebot consent script" },
];

/** What a <meta name="generator"> value names. Generators are written by the CMS itself, so they are strong evidence. */
const GENERATORS: { re: RegExp; name: string; category: TechCategory }[] = [
  { re: new RegExp(`^WordPress\\s*${VERSION}?`, "i"), name: "WordPress", category: "CMS" },
  { re: new RegExp(`^Drupal\\s*${VERSION}?`, "i"), name: "Drupal", category: "CMS" },
  { re: new RegExp(`^Joomla!?\\s*${VERSION}?`, "i"), name: "Joomla", category: "CMS" },
  { re: new RegExp(`^Ghost\\s*${VERSION}?`, "i"), name: "Ghost", category: "CMS" },
  { re: new RegExp(`^TYPO3\\s*(?:CMS\\s*)?${VERSION}?`, "i"), name: "TYPO3", category: "CMS" },
  { re: new RegExp(`^Elementor\\s*${VERSION}?`, "i"), name: "Elementor", category: "PAGE_BUILDER" },
  { re: /^WPBakery/i, name: "WPBakery", category: "PAGE_BUILDER" },
  { re: new RegExp(`^WooCommerce\\s*${VERSION}?`, "i"), name: "WooCommerce", category: "ECOMMERCE" },
  { re: /^PrestaShop/i, name: "PrestaShop", category: "ECOMMERCE" },
  { re: /^Wix\.com/i, name: "Wix", category: "SITE_BUILDER" },
  { re: /^Squarespace/i, name: "Squarespace", category: "SITE_BUILDER" },
  { re: /^Webflow/i, name: "Webflow", category: "SITE_BUILDER" },
  { re: /Go Daddy Website Builder|GoDaddy/i, name: "GoDaddy Website Builder", category: "SITE_BUILDER" },
  { re: /^Site Builder Hostinger|Zyro/i, name: "Hostinger Website Builder", category: "SITE_BUILDER" },
  { re: new RegExp(`^Gatsby\\s*${VERSION}?`, "i"), name: "Gatsby", category: "FRONTEND_FRAMEWORK" },
  { re: new RegExp(`^Astro\\s*v?${VERSION}?`, "i"), name: "Astro", category: "FRONTEND_FRAMEWORK" },
  { re: new RegExp(`^Hugo\\s*${VERSION}?`, "i"), name: "Hugo", category: "FRONTEND_FRAMEWORK" },
  { re: new RegExp(`^Jekyll\\s*v?${VERSION}?`, "i"), name: "Jekyll", category: "FRONTEND_FRAMEWORK" },
];

/** Hosting/CDN fingerprints from response headers. */
const HOSTING_HEADERS: { name: string; test: (h: Record<string, string>) => string | null }[] = [
  { name: "Cloudflare", test: (h) => (h["cf-ray"] ? "Header cf-ray" : /^cloudflare$/i.test(h.server ?? "") ? "Header server: cloudflare" : null) },
  { name: "Vercel", test: (h) => (h["x-vercel-id"] ? "Header x-vercel-id" : /^vercel/i.test(h.server ?? "") ? "Header server: Vercel" : null) },
  { name: "Netlify", test: (h) => (h["x-nf-request-id"] ? "Header x-nf-request-id" : /^netlify/i.test(h.server ?? "") ? "Header server: Netlify" : null) },
  { name: "Amazon CloudFront", test: (h) => (h["x-amz-cf-id"] ? "Header x-amz-cf-id" : null) },
  { name: "Fastly", test: (h) => (h["x-fastly-request-id"] ? "Header x-fastly-request-id" : null) },
  { name: "GitHub Pages", test: (h) => (/^github\.com$/i.test(h.server ?? "") ? "Header server: GitHub.com" : null) },
  { name: "WP Engine", test: (h) => (h["wpe-backend"] || /wp engine/i.test(h["x-powered-by"] ?? "") ? "WP Engine headers" : null) },
  { name: "Kinsta", test: (h) => (h["x-kinsta-cache"] ? "Header x-kinsta-cache" : null) },
  { name: "Hostinger", test: (h) => (/hostinger/i.test(h.platform ?? "") ? `Header platform: ${short(h.platform)}` : null) },
  { name: "Firebase Hosting", test: (h) => (/firebase/i.test(h["x-powered-by"] ?? "") ? "Header x-powered-by: Firebase" : null) },
];

/** `server` header products that are web servers (anything else, like "cloudflare", is handled as hosting or ignored). */
const WEB_SERVERS: { re: RegExp; name: string }[] = [
  { re: new RegExp(`^nginx(?:/${VERSION})?`, "i"), name: "Nginx" },
  { re: new RegExp(`^openresty(?:/${VERSION})?`, "i"), name: "OpenResty" },
  { re: new RegExp(`^Apache(?:/${VERSION})?`, "i"), name: "Apache" },
  { re: new RegExp(`^LiteSpeed(?:/${VERSION})?`, "i"), name: "LiteSpeed" },
  { re: new RegExp(`^Microsoft-IIS(?:/${VERSION})?`, "i"), name: "Microsoft IIS" },
  { re: new RegExp(`^Caddy(?:/${VERSION})?`, "i"), name: "Caddy" },
];

/** `x-powered-by` values. */
const POWERED_BY: { re: RegExp; name: string; category: TechCategory }[] = [
  { re: new RegExp(`PHP(?:/${VERSION})?`, "i"), name: "PHP", category: "BACKEND" },
  { re: /ASP\.NET/i, name: "ASP.NET", category: "BACKEND" },
  { re: /^Express$/i, name: "Express (Node.js)", category: "BACKEND" },
  { re: new RegExp(`^Next\\.js\\s*${VERSION}?`, "i"), name: "Next.js", category: "FRONTEND_FRAMEWORK" },
  { re: /^Nuxt/i, name: "Nuxt", category: "FRONTEND_FRAMEWORK" },
  { re: /Wix/i, name: "Wix", category: "SITE_BUILDER" },
  { re: /Squarespace/i, name: "Squarespace", category: "SITE_BUILDER" },
];

/** Session cookie names that identify a backend. */
const COOKIES: { re: RegExp; name: string; label: string }[] = [
  { re: /(^|\n)PHPSESSID=/i, name: "PHP", label: "PHPSESSID" },
  { re: /(^|\n)laravel_session=/i, name: "Laravel", label: "laravel_session" },
  { re: /(^|\n)ASP\.NET_SessionId=/i, name: "ASP.NET", label: "ASP.NET_SessionId" },
  { re: /(^|\n)JSESSIONID=/i, name: "Java", label: "JSESSIONID" },
  { re: /(^|\n)_shopify_[a-z]+=/i, name: "Shopify", label: "_shopify_*" },
  { re: /(^|\n)ci_session=/i, name: "CodeIgniter", label: "ci_session" },
];

/** Detects technologies from one page. Results are de-duplicated by name; a versioned sighting wins. */
export function detectTechnologies({ html, headers = {}, runtime }: TechInput): DetectedTechnology[] {
  const found = new Map<string, DetectedTechnology>();
  const add = (name: string, category: TechCategory, version: string | null, evidence: string) => {
    const prev = found.get(name);
    if (!prev || (!prev.version && version)) found.set(name, { name, category, version: version || null, evidence: short(evidence, 140) });
  };

  for (const gen of html.matchAll(/<meta[^>]+name=["']generator["'][^>]*>/gi)) {
    const content = gen[0].match(/content=["']([^"']+)["']/i)?.[1]?.trim();
    if (!content) continue;
    for (const g of GENERATORS) {
      const m = content.match(g.re);
      if (m) add(g.name, g.category, m[1] ?? null, `<meta name="generator" content="${short(content, 60)}">`);
    }
  }

  for (const r of HTML_RULES) {
    if (!r.html?.test(html)) continue;
    add(r.name, r.category, r.version ? (html.match(r.version)?.[1] ?? null) : null, r.evidence);
  }

  const jq = html.match(/jquery[.-]?(\d+\.\d+(?:\.\d+)?)(?:\.min)?\.js/i) ?? html.match(/jquery\.(?:min\.)?js\?ver=(\d+\.\d+(?:\.\d+)?)/i);
  if (jq) add("jQuery", "UI_LIBRARY", jq[1], `jQuery ${jq[1]} script`);
  else if (/jquery(\.min)?\.js/i.test(html)) add("jQuery", "UI_LIBRARY", null, "jQuery script");

  // Response headers
  const server = headers.server?.split("\n")[0].trim() ?? "";
  for (const s of WEB_SERVERS) {
    const m = server.match(s.re);
    if (m) add(s.name, "SERVER", m[1] ?? null, `Header server: ${short(server, 60)}`);
  }
  for (const poweredBy of (headers["x-powered-by"] ?? "").split(/\n|,\s*/).map((v) => v.trim()).filter(Boolean)) {
    for (const p of POWERED_BY) {
      const m = poweredBy.match(p.re);
      if (m) add(p.name, p.category, m[1] ?? null, `Header x-powered-by: ${short(poweredBy, 60)}`);
    }
  }
  if (headers["x-aspnet-version"]) add("ASP.NET", "BACKEND", headers["x-aspnet-version"].match(/\d+(\.\d+)*/)?.[0] ?? null, `Header x-aspnet-version: ${short(headers["x-aspnet-version"], 30)}`);
  if (/drupal/i.test(headers["x-generator"] ?? "") || headers["x-drupal-cache"]) add("Drupal", "CMS", headers["x-generator"]?.match(/Drupal\s*(\d+)/i)?.[1] ?? null, headers["x-generator"] ? `Header x-generator: ${short(headers["x-generator"], 40)}` : "Header x-drupal-cache");
  if (headers["x-shopify-stage"] || headers["x-shopid"]) add("Shopify", "ECOMMERCE", null, "Shopify response headers");
  if (headers["x-wix-request-id"]) add("Wix", "SITE_BUILDER", null, "Header x-wix-request-id");
  if (/^Magento/i.test(headers["x-magento-tags"] ?? "") || headers["x-magento-cache-debug"]) add("Magento", "ECOMMERCE", null, "Magento response headers");
  for (const h of HOSTING_HEADERS) {
    const evidence = h.test(headers);
    if (evidence) add(h.name, "HOSTING", null, evidence);
  }
  const cookies = headers["set-cookie"] ?? "";
  for (const c of COOKIES) {
    if (c.re.test(cookies)) add(c.name, c.name === "Shopify" ? "ECOMMERCE" : "BACKEND", null, `Sets a ${c.label} cookie`);
  }

  // Markers from the running page (the strongest evidence for client-side frameworks).
  if (runtime) {
    if (runtime.react) add("React", "FRONTEND_FRAMEWORK", runtime.reactVersion, "React is mounted on the page (React internals on DOM elements)");
    if (runtime.nextData) add("Next.js", "FRONTEND_FRAMEWORK", runtime.nextVersion, "Next.js runtime data on the page");
    if (runtime.nuxt) add("Nuxt", "FRONTEND_FRAMEWORK", null, "Nuxt runtime data on the page (__NUXT__)");
    if (runtime.vue) add("Vue.js", "FRONTEND_FRAMEWORK", runtime.vueVersion, "Vue is mounted on the page");
    if (runtime.angularVersion) add("Angular", "FRONTEND_FRAMEWORK", runtime.angularVersion, `Angular app (ng-version="${short(runtime.angularVersion, 20)}")`);
    if (runtime.angularJs) add("AngularJS", "FRONTEND_FRAMEWORK", null, "AngularJS global (window.angular) on the page");
    if (runtime.svelte) add("Svelte", "FRONTEND_FRAMEWORK", null, "Svelte-scoped svelte-* classes on the page");
    if (runtime.gatsby) add("Gatsby", "FRONTEND_FRAMEWORK", null, "Gatsby root element on the page");
    if (runtime.remix) add("Remix", "FRONTEND_FRAMEWORK", null, "Remix runtime context on the page");
    if (runtime.astro) add("Astro", "FRONTEND_FRAMEWORK", null, "Astro islands on the page");
    if (runtime.alpine) add("Alpine.js", "FRONTEND_FRAMEWORK", null, "Alpine.js global on the page");
    if (runtime.jqueryVersion) add("jQuery", "UI_LIBRARY", runtime.jqueryVersion, `jQuery ${short(runtime.jqueryVersion, 20)} loaded on the page`);
  }

  // A meta-framework implies its UI library even when the runtime probe didn't run.
  if ((found.has("Next.js") || found.has("Gatsby") || found.has("Remix")) && !found.has("React")) add("React", "FRONTEND_FRAMEWORK", null, `Implied by ${["Next.js", "Gatsby", "Remix"].find((n) => found.has(n))}`);
  if (found.has("Nuxt") && !found.has("Vue.js")) add("Vue.js", "FRONTEND_FRAMEWORK", null, "Implied by Nuxt");
  if (found.has("WooCommerce") && !found.has("WordPress")) add("WordPress", "CMS", null, "Implied by WooCommerce");
  if (found.has("Laravel") && !found.has("PHP")) add("PHP", "BACKEND", null, "Implied by Laravel");
  // Hosted builders run their own servers: a "PHP" link guess there would be noise.
  if (["Wix", "Squarespace", "Shopify", "Webflow"].some((n) => found.has(n)) && found.get("PHP")?.evidence === "Links to .php pages") found.delete("PHP");

  return [...found.values()];
}

/** Merges per-page detections into one site-wide list (first sighting wins, versions fill in). */
export function mergeTechnologies(lists: DetectedTechnology[][]): DetectedTechnology[] {
  const out = new Map<string, DetectedTechnology>();
  for (const t of lists.flat()) {
    const prev = out.get(t.name);
    if (!prev || (!prev.version && t.version)) out.set(t.name, t);
  }
  const order = (c: TechCategory) => ["CMS", "SITE_BUILDER", "ECOMMERCE", "FRONTEND_FRAMEWORK", "BACKEND", "SERVER", "HOSTING", "PAGE_BUILDER", "UI_LIBRARY", "ANALYTICS", "OTHER"].indexOf(c);
  return [...out.values()].sort((a, b) => order(a.category) - order(b.category) || a.name.localeCompare(b.name));
}

/** "WordPress 6.4.2" / "React". */
export const techLabel = (t: Pick<DetectedTechnology, "name" | "version">) => (t.version ? `${t.name} ${t.version}` : t.name);

/**
 * Runs inside the inspected page. Reads framework markers only; it never changes the page.
 * Kept self-contained because Playwright serialises it into the page.
 */
export const RUNTIME_PROBE = (): RuntimeSignals => {
  const w = window as unknown as Record<string, unknown> & {
    React?: { version?: string };
    next?: { version?: string };
    Vue?: { version?: string };
    jQuery?: { fn?: { jquery?: string } };
  };
  const els = Array.from(document.querySelectorAll("body, body *")).slice(0, 400);
  const keysOf = (el: Element) => Object.keys(el);
  const react = !!document.querySelector("[data-reactroot]") || els.some((el) => keysOf(el).some((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactContainer$") || k.startsWith("__reactInternalInstance$")));
  const vueApp = els.find((el) => (el as unknown as { __vue_app__?: unknown }).__vue_app__) as unknown as { __vue_app__?: { version?: string } } | undefined;
  const vue2 = els.some((el) => (el as unknown as { __vue__?: unknown }).__vue__);
  const str = (v: unknown) => (typeof v === "string" && v.length < 40 ? v : null);
  return {
    react,
    reactVersion: str(w.React?.version),
    nextData: !!w.__NEXT_DATA__ || !!w.__next_f,
    nextVersion: str(w.next?.version),
    nuxt: !!w.__NUXT__ || !!w.$nuxt,
    vue: !!vueApp || vue2 || !!w.Vue,
    vueVersion: str(vueApp?.__vue_app__?.version) ?? str(w.Vue?.version),
    angularVersion: str(document.querySelector("[ng-version]")?.getAttribute("ng-version")),
    angularJs: !!w.angular,
    svelte: !!document.querySelector('[class*="svelte-"]'),
    gatsby: !!document.getElementById("___gatsby"),
    remix: !!w.__remixContext,
    astro: !!document.querySelector("astro-island"),
    alpine: !!w.Alpine,
    jqueryVersion: str(w.jQuery?.fn?.jquery),
  };
};
