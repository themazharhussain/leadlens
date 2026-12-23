import { extractPage, isSocialProfile, rankInternalLinks } from "./extractor.js";
import { isAllowedByRobots, parseRobots } from "./robots.js";

const HTML = `<!doctype html><html lang="en"><head>
<title>  Joe's   Bistro | Leeds </title>
<meta name="description" content="Family bistro in Leeds">
<meta name="generator" content="WordPress 4.2">
<script src="/wp-includes/js/jquery/jquery-1.7.2.min.js"></script>
</head><body>
<header><nav><a href="/">Home</a><a href="/about">About us</a><a href="/contact">Contact</a></nav></header>
<h1>Welcome to Joe's</h1><h2>Menu</h2>
<p>Call us on <a href="tel:+44 113 496 0000">0113 496 0000</a> or email <a href="mailto:Hello@JoesBistro.co.uk?subject=hi">us</a>.</p>
<p>Write to bookings@joesbistro.co.uk for parties.</p>
<img src="/a.jpg" alt="Dining room"><img src="/b.jpg"><img data-src="/c.jpg" alt="">
<a href="https://www.facebook.com/joesbistro">Facebook</a>
<a href="https://other.example/page">Partner</a>
<a href="javascript:void(0)">x</a><a href="#top">top</a>
<font color="red">Special!</font><center>Centered</center>
<form><input type="email" name="email"><textarea></textarea></form>
<script>var ignored = "this text should not count";</script>
<footer>© 2009 - 2016 Joe's Bistro</footer>
</body></html>`;

describe("extractPage", () => {
  const page = extractPage(HTML, "https://www.joesbistro.co.uk/");

  it("reads metadata and headings", () => {
    expect(page.title).toBe("Joe's Bistro | Leeds");
    expect(page.metaDescription).toBe("Family bistro in Leeds");
    expect(page.hasViewportMeta).toBe(false);
    expect(page.lang).toBe("en");
    expect(page.headings.h1).toEqual(["Welcome to Joe's"]);
    expect(page.headings.h2).toEqual(["Menu"]);
  });

  it("separates internal and external links and skips junk hrefs", () => {
    expect(page.links.internal).toEqual(
      expect.arrayContaining(["https://www.joesbistro.co.uk/", "https://www.joesbistro.co.uk/about", "https://www.joesbistro.co.uk/contact"]),
    );
    expect(page.links.external).toEqual(expect.arrayContaining(["https://www.facebook.com/joesbistro", "https://other.example/page"]));
    expect([...page.links.internal, ...page.links.external].some((l) => l.startsWith("javascript") || l.includes("#"))).toBe(false);
  });

  it("finds contact details, socials and forms", () => {
    expect(page.contacts.emails).toEqual(expect.arrayContaining(["hello@joesbistro.co.uk", "bookings@joesbistro.co.uk"]));
    expect(page.contacts.phones).toEqual(["+441134960000"]);
    expect(page.contacts.socials.facebook).toBe("https://www.facebook.com/joesbistro");
    expect(page.contacts.forms).toBe(1);
    expect(page.signals.contactForm).toBe(true);
  });

  it("reports images, navigation, technology and age markers", () => {
    expect(page.images).toHaveLength(3);
    expect(page.images.filter((i) => !i.alt)).toHaveLength(2);
    expect(page.navigation.map((n) => n.label)).toEqual(["Home", "About us", "Contact"]);
    expect(page.technologies).toEqual(expect.arrayContaining(["WordPress 4.2", "jQuery 1.7.2"]));
    expect(page.techStack.find((t) => t.name === "WordPress")).toMatchObject({ category: "CMS", version: "4.2" });
    expect(page.copyrightYear).toBe(2016);
    expect(page.outdatedMarkup.join(" ")).toMatch(/font/);
    expect(page.outdatedMarkup.join(" ")).toMatch(/center/);
  });

  it("excludes script text from visible text", () => {
    expect(page.text).not.toContain("should not count");
    expect(page.wordCount).toBeGreaterThan(20);
  });

  it("detects booking and shop signals", () => {
    const shop = extractPage(`<html><body><button>Add to basket</button><a href="https://calendly.com/x">Book now</a></body></html>`, "https://s.example/");
    expect(shop.signals.ecommerce).toBe(true);
    expect(shop.signals.booking).toBe(true);
    expect(shop.signals.liveChat).toBe(false);
  });
});

describe("rankInternalLinks", () => {
  it("prefers contact/about/services pages and skips files and admin pages", () => {
    const ranked = rankInternalLinks(
      [
        "https://x.example/blog/post-1",
        "https://x.example/contact",
        "https://x.example/menu.pdf",
        "https://x.example/wp-admin/",
        "https://x.example/about",
        "https://x.example/services",
      ],
      new Set(),
    );
    expect(ranked.slice(0, 3)).toEqual(["https://x.example/contact", "https://x.example/about", "https://x.example/services"]);
    expect(ranked).not.toContain("https://x.example/menu.pdf");
    expect(ranked).not.toContain("https://x.example/wp-admin/");
  });
});

describe("robots.txt", () => {
  const rules = parseRobots(`User-agent: *\nDisallow: /private\nAllow: /private/ok\nDisallow: /*.php$\n\nUser-agent: OtherBot\nDisallow: /`);
  it("applies longest-match precedence", () => {
    expect(isAllowedByRobots(rules, "/")).toBe(true);
    expect(isAllowedByRobots(rules, "/private/x")).toBe(false);
    expect(isAllowedByRobots(rules, "/private/ok/page")).toBe(true);
    expect(isAllowedByRobots(rules, "/index.php")).toBe(false);
    expect(isAllowedByRobots(rules, "/index.php?x=1")).toBe(true);
  });
  it("uses a group that names our agent over *", () => {
    const own = parseRobots(`User-agent: *\nDisallow: /\n\nUser-agent: LeadLens\nAllow: /`);
    expect(isAllowedByRobots(own, "/anything")).toBe(true);
  });
});

describe("isSocialProfile", () => {
  const ok = (network: string, url: string) => isSocialProfile(network, new URL(url));

  it("keeps account and page links", () => {
    expect(ok("facebook", "https://www.facebook.com/joesbistro/")).toBe(true);
    expect(ok("facebook", "https://www.facebook.com/profile.php?id=1000123")).toBe(true);
    expect(ok("facebook", "https://www.facebook.com/pages/Joes-Bistro/123456")).toBe(true);
    expect(ok("instagram", "https://instagram.com/joesbistro")).toBe(true);
    expect(ok("twitter", "https://x.com/joesbistro")).toBe(true);
    expect(ok("linkedin", "https://www.linkedin.com/company/joes-bistro")).toBe(true);
    expect(ok("youtube", "https://www.youtube.com/@joesbistro")).toBe(true);
    expect(ok("tiktok", "https://www.tiktok.com/@joesbistro")).toBe(true);
  });

  it("skips share buttons, single posts, videos, logins and bare homepages", () => {
    expect(ok("facebook", "https://www.facebook.com/sharer/sharer.php?u=https://joes.example")).toBe(false);
    expect(ok("facebook", "https://www.facebook.com/")).toBe(false);
    expect(ok("facebook", "https://www.facebook.com/profile.php")).toBe(false);
    expect(ok("instagram", "https://www.instagram.com/p/Cx12abc/")).toBe(false);
    expect(ok("twitter", "https://twitter.com/intent/tweet?text=hi")).toBe(false);
    expect(ok("twitter", "https://twitter.com/joesbistro/status/123")).toBe(false);
    expect(ok("linkedin", "https://www.linkedin.com/shareArticle?url=x")).toBe(false);
    expect(ok("youtube", "https://www.youtube.com/watch?v=abc")).toBe(false);
    expect(ok("tiktok", "https://www.tiktok.com/@joes/video/123")).toBe(false);
  });

  it("ignores a share button that comes before the real profile link", () => {
    const html = `<a href="https://www.facebook.com/sharer/sharer.php?u=x">Share</a><a href="https://www.facebook.com/joesbistro">Facebook</a>`;
    expect(extractPage(html, "https://joes.example/").contacts.socials.facebook).toBe("https://www.facebook.com/joesbistro");
  });
});
