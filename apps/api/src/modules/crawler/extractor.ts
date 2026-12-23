import type { DetectedTechnology } from "@leadlens/shared";
import * as cheerio from "cheerio";
import { detectTechnologies, techLabel } from "./tech-detect.js";

/** Everything we learn from one page's HTML. Pure function of (html, url): easy to test. */
export interface ExtractedPage {
  url: string;
  title: string | null;
  metaDescription: string | null;
  hasViewportMeta: boolean;
  lang: string | null;
  canonical: string | null;
  headings: { h1: string[]; h2: string[]; h3: string[] };
  text: string;
  wordCount: number;
  links: { internal: string[]; external: string[] };
  images: { src: string; alt: string | null }[];
  contacts: { emails: string[]; phones: string[]; forms: number; socials: Record<string, string> };
  navigation: { label: string; href: string }[];
  signals: PageSignals;
  technologies: string[];
  techStack: DetectedTechnology[];
  copyrightYear: number | null;
  outdatedMarkup: string[];
}

export interface PageSignals {
  ecommerce: boolean;
  booking: boolean;
  liveChat: boolean;
  login: boolean;
  newsletter: boolean;
  contactForm: boolean;
  search: boolean;
  blog: boolean;
  testimonials: boolean;
  map: boolean;
  whatsapp: boolean;
  matched: string[];
}

const SOCIAL_HOSTS: Record<string, RegExp> = {
  facebook: /(^|\.)facebook\.com$/,
  instagram: /(^|\.)instagram\.com$/,
  linkedin: /(^|\.)linkedin\.com$/,
  twitter: /(^|\.)(twitter\.com|x\.com)$/,
  youtube: /(^|\.)(youtube\.com|youtu\.be)$/,
  tiktok: /(^|\.)tiktok\.com$/,
};

/**
 * True when a social URL points at an account/page, not a share button, a single post, a video or a login page.
 * Only profiles are worth keeping as "their Facebook page".
 */
export function isSocialProfile(network: string, url: URL): boolean {
  const path = url.pathname.replace(/\/+$/, "");
  const first = path.split("/")[1]?.toLowerCase() ?? "";
  if (!first) return false; // the network's homepage
  switch (network) {
    case "facebook":
      if (first === "profile.php") return url.searchParams.has("id");
      if (first === "pages" || first === "people") return path.split("/").length >= 3;
      return !["sharer", "sharer.php", "share", "share.php", "dialog", "plugins", "tr", "login", "login.php", "hashtag", "watch", "photo", "photo.php", "events", "groups", "help", "policies", "privacy", "legal", "business", "home.php", "l.php", "story.php", "permalink.php"].includes(first);
    case "instagram":
      return !["p", "reel", "reels", "tv", "explore", "accounts", "stories", "direct", "about", "legal"].includes(first);
    case "twitter":
      return !["intent", "share", "home", "hashtag", "search", "i", "login", "explore", "settings", "tos", "privacy"].includes(first) && !path.includes("/status/");
    case "linkedin":
      return ["company", "in", "school", "showcase"].includes(first) && path.split("/").length >= 3;
    case "youtube":
      return first.startsWith("@") || ["channel", "c", "user"].includes(first);
    case "tiktok":
      return first.startsWith("@") && !path.includes("/video/");
    default:
      return true;
  }
}

const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,24}\b/gi;
const IGNORED_EMAIL = /\.(png|jpe?g|gif|webp|svg)$|@(sentry|example|domain|email)\./i;

const SIGNAL_PATTERNS: Record<Exclude<keyof PageSignals, "matched" | "contactForm">, RegExp[]> = {
  ecommerce: [/add to (cart|basket|bag)/i, /\b(checkout|shopping cart|your basket)\b/i, /cdn\.shopify\.com|woocommerce|bigcommerce|ecwid|snipcart/i],
  booking: [/\bbook (now|online|an appointment|a table|a consultation)\b/i, /\b(reserve a table|make a reservation|schedule an appointment)\b/i, /calendly\.com|acuityscheduling|fresha\.com|booksy\.com|setmore|simplybook|opentable|resdiary|square\.site\/book|zocdoc|mindbodyonline|treatwell/i],
  liveChat: [/tawk\.to|intercom(cdn)?\.(io|com)|js\.driftt\.com|crisp\.chat|zdassets\.com|livechatinc|tidio|hs-scripts\.com|olark|freshchat|chatbase/i],
  login: [/\b(log ?in|sign ?in|my account|client portal|customer portal)\b/i],
  newsletter: [/\b(newsletter|subscribe)\b/i, /mailchimp|list-manage\.com|klaviyo|convertkit/i],
  search: [/type=["']search["']|role=["']search["']/i],
  blog: [/\/(blog|news|articles)\b/i],
  testimonials: [/\b(testimonials?|reviews?|what our (clients|customers) say)\b/i],
  map: [/google\.com\/maps|maps\.googleapis|openstreetmap|mapbox/i],
  whatsapp: [/wa\.me\/|api\.whatsapp\.com/i],
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
const uniq = <T>(arr: T[]) => [...new Set(arr)];

function absolute(href: string | undefined, base: string): URL | null {
  if (!href) return null;
  const trimmed = href.trim();
  if (!trimmed || trimmed.startsWith("#") || /^(javascript|data):/i.test(trimmed)) return null;
  try {
    return new URL(trimmed, base);
  } catch {
    return null;
  }
}

function sameSite(a: string, b: string) {
  const strip = (h: string) => h.toLowerCase().replace(/^www\./, "");
  return strip(a) === strip(b);
}

export function extractPage(html: string, pageUrl: string): ExtractedPage {
  const $ = cheerio.load(html);
  const base = $("base[href]").attr("href") ? new URL($("base[href]").attr("href")!, pageUrl).toString() : pageUrl;
  const host = new URL(pageUrl).hostname;
  const rawHtml = html;

  const title = clean($("head > title").first().text()) || null;
  const metaDescription = clean($('meta[name="description" i]').attr("content") ?? "") || null;
  const hasViewportMeta = $('meta[name="viewport" i]').length > 0;
  const lang = $("html").attr("lang")?.trim() || null;
  const canonical = $('link[rel="canonical" i]').attr("href") ?? null;

  const headings = {
    h1: $("h1").map((_, el) => clean($(el).text())).get().filter(Boolean).slice(0, 10),
    h2: $("h2").map((_, el) => clean($(el).text())).get().filter(Boolean).slice(0, 20),
    h3: $("h3").map((_, el) => clean($(el).text())).get().filter(Boolean).slice(0, 20),
  };

  // Links, contacts and socials are read before stripping scripts so nothing is missed.
  const internal: string[] = [];
  const external: string[] = [];
  const emails: string[] = [];
  const phones: string[] = [];
  const socials: Record<string, string> = {};
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href")!.trim();
    if (/^mailto:/i.test(href)) {
      const email = decodeURIComponent(href.slice(7).split("?")[0]).trim().toLowerCase();
      if (email) emails.push(email);
      return;
    }
    if (/^tel:/i.test(href)) {
      const phone = decodeURIComponent(href.slice(4)).replace(/[^\d+]/g, "");
      if (phone.length >= 6) phones.push(phone);
      return;
    }
    const url = absolute(href, base);
    if (!url || !/^https?:$/.test(url.protocol)) return;
    url.hash = "";
    for (const [name, re] of Object.entries(SOCIAL_HOSTS)) {
      if (re.test(url.hostname) && !socials[name] && isSocialProfile(name, url)) socials[name] = url.toString();
    }
    (sameSite(url.hostname, host) ? internal : external).push(url.toString());
  });

  const navigation: { label: string; href: string }[] = [];
  $("nav a[href], header a[href], [role=navigation] a[href]").each((_, el) => {
    const label = clean($(el).text()) || $(el).attr("aria-label") || $(el).attr("title") || "";
    const url = absolute($(el).attr("href"), base);
    if (label && url && navigation.length < 40 && !navigation.some((n) => n.href === url.toString())) {
      navigation.push({ label: label.slice(0, 60), href: url.toString() });
    }
  });

  const images = $("img")
    .map((_, el) => {
      const src = $(el).attr("src") || $(el).attr("data-src") || "";
      const url = absolute(src, base);
      const alt = $(el).attr("alt");
      return { src: url ? url.toString() : src, alt: alt === undefined ? null : clean(alt) };
    })
    .get()
    .slice(0, 300);

  const forms = $("form").length;
  const contactForm =
    $("form").filter((_, f) => $(f).find('textarea, input[type="email" i], input[name*="email" i]').length > 0).length > 0;

  const outdatedMarkup: string[] = [];
  if ($("font").length) outdatedMarkup.push(`<font> tags (${$("font").length})`);
  if ($("marquee, blink").length) outdatedMarkup.push("<marquee>/<blink> tags");
  if ($("center").length) outdatedMarkup.push(`<center> tags (${$("center").length})`);
  if ($('embed[src$=".swf" i], object[data$=".swf" i], param[value$=".swf" i]').length) outdatedMarkup.push("Flash (.swf) content");
  if ($("table[width], td[bgcolor], body[bgcolor]").length >= 3) outdatedMarkup.push("table-based layout attributes (width/bgcolor)");
  if ($("frameset, frame").length) outdatedMarkup.push("<frameset> layout");

  // Markup-only detection here; the crawler adds response headers and runtime markers.
  const techStack = detectTechnologies({ html: rawHtml });

  // Visible text: drop non-content elements.
  $("script, style, noscript, svg, template, iframe").remove();
  const text = clean($("body").text() || $.root().text());
  const wordCount = text ? text.split(" ").length : 0;

  for (const match of text.match(EMAIL_RE) ?? []) emails.push(match.toLowerCase());

  const years = [...text.matchAll(/(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})/gi)]
    .map((m) => Number(m[1]))
    .filter((y) => y >= 1995 && y <= 2100);
  const copyrightYear = years.length ? Math.max(...years) : null;

  const matched: string[] = [];
  const signals = Object.fromEntries(
    Object.entries(SIGNAL_PATTERNS).map(([key, patterns]) => {
      const hit = patterns.some((re) => re.test(rawHtml));
      if (hit) matched.push(key);
      return [key, hit];
    }),
  ) as Omit<PageSignals, "matched" | "contactForm">;
  if (contactForm) matched.push("contactForm");

  return {
    url: pageUrl,
    title,
    metaDescription,
    hasViewportMeta,
    lang,
    canonical,
    headings,
    text,
    wordCount,
    links: { internal: uniq(internal).slice(0, 300), external: uniq(external).slice(0, 150) },
    images,
    contacts: {
      emails: uniq(emails.filter((e) => !IGNORED_EMAIL.test(e))).slice(0, 20),
      phones: uniq(phones).slice(0, 20),
      forms,
      socials,
    },
    navigation,
    signals: { ...signals, contactForm, matched },
    technologies: techStack.map(techLabel),
    techStack,
    copyrightYear,
    outdatedMarkup,
  };
}

const PRIORITY_PATHS = [
  /contact/i,
  /about/i,
  /services?/i,
  /products?|shop|store/i,
  /book|booking|appointments?|reserv/i,
  /pricing|prices|menu/i,
  /portfolio|work|projects|gallery/i,
];
const SKIP_PATHS = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp4|mp3|avi|mov)$|\/(wp-admin|wp-login|cart|checkout|login|signin|account|feed)\b|[?&](add-to-cart|replytocom)=/i;

/** Picks the most informative internal pages to visit next (contact, about, services...). */
export function rankInternalLinks(links: string[], visited: Set<string>): string[] {
  const candidates = uniq(
    links
      .map((l) => {
        try {
          const u = new URL(l);
          u.hash = "";
          return u.toString();
        } catch {
          return null;
        }
      })
      .filter((l): l is string => !!l && !visited.has(l) && !SKIP_PATHS.test(l)),
  );
  const score = (url: string) => {
    const path = new URL(url).pathname;
    const idx = PRIORITY_PATHS.findIndex((re) => re.test(path));
    const depth = path.split("/").filter(Boolean).length;
    return (idx === -1 ? 100 : idx * 10) + depth;
  };
  return candidates.sort((a, b) => score(a) - score(b));
}
