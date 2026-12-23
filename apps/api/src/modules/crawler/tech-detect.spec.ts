import type { DetectedTechnology } from "@leadlens/shared";
import { unsupportedSoftware } from "../analysis/rule-checks.js";
import { detectTechnologies, mergeTechnologies, type RuntimeSignals, techLabel } from "./tech-detect.js";

const names = (list: DetectedTechnology[]) => list.map((t) => t.name).sort();
const byName = (list: DetectedTechnology[]) => Object.fromEntries(list.map((t) => [t.name, t]));
const runtime = (over: Partial<RuntimeSignals> = {}): RuntimeSignals => ({
  react: false, reactVersion: null, nextData: false, nextVersion: null, nuxt: false, vue: false, vueVersion: null, angularVersion: null,
  angularJs: false, svelte: false, gatsby: false, remix: false, astro: false, alpine: false, jqueryVersion: null, ...over,
});

describe("detectTechnologies", () => {
  it("reads WordPress, its page builder and plugins from markup and generator tags", () => {
    const html = `<meta name="generator" content="WordPress 6.4.2"><meta name="generator" content="Elementor 3.18.3; features: e_dom_optimization">
      <link rel="stylesheet" href="/wp-content/plugins/woocommerce/assets/css/woocommerce.css">
      <div class="elementor-section"></div><script src="/wp-includes/js/jquery/jquery.min.js?ver=3.7.1"></script>
      <script async src="https://www.googletagmanager.com/gtag/js?id=G-X"></script>`;
    const t = byName(detectTechnologies({ html }));
    expect(t.WordPress).toMatchObject({ category: "CMS", version: "6.4.2", evidence: expect.stringContaining('content="WordPress 6.4.2"') });
    expect(t.Elementor).toMatchObject({ category: "PAGE_BUILDER", version: "3.18.3" });
    expect(t.WooCommerce.category).toBe("ECOMMERCE");
    expect(t.jQuery.version).toBe("3.7.1");
    expect(t["Google Analytics"].category).toBe("ANALYTICS");
  });

  it("reads server, backend, hosting and cookies from response headers", () => {
    const t = byName(
      detectTechnologies({
        html: "<p>hi</p>",
        headers: { server: "nginx/1.18.0", "x-powered-by": "PHP/8.1.2", "cf-ray": "abc-LHR", "set-cookie": "laravel_session=x; path=/\nXSRF-TOKEN=y" },
      }),
    );
    expect(t.Nginx).toMatchObject({ category: "SERVER", version: "1.18.0", evidence: "Header server: nginx/1.18.0" });
    expect(t.PHP).toMatchObject({ category: "BACKEND", version: "8.1.2" });
    expect(t.Cloudflare).toMatchObject({ category: "HOSTING", evidence: "Header cf-ray" });
    expect(t.Laravel).toMatchObject({ category: "BACKEND", evidence: "Sets a laravel_session cookie" });
  });

  it("confirms client-side frameworks from the running page and fills in implied ones", () => {
    const next = byName(detectTechnologies({ html: '<script src="/_next/static/chunks/main.js"></script>', runtime: runtime({ nextData: true, react: true, reactVersion: "19.1.0" }) }));
    expect(next["Next.js"].category).toBe("FRONTEND_FRAMEWORK");
    expect(next.React.version).toBe("19.1.0");

    const nuxt = names(detectTechnologies({ html: '<script src="/_nuxt/entry.js"></script>' }));
    expect(nuxt).toEqual(["Nuxt", "Vue.js"]);

    const angular = byName(detectTechnologies({ html: '<app-root ng-version="17.3.1"></app-root>' }));
    expect(angular.Angular.version).toBe("17.3.1");
  });

  it("recognises hosted builders and drops guesses that don't fit them", () => {
    const wix = names(detectTechnologies({ html: '<img src="https://static.wixstatic.com/media/a.jpg"><a href="/page.php">x</a>', headers: { "x-wix-request-id": "1" } }));
    expect(wix).toEqual(["Wix"]);
    expect(names(detectTechnologies({ html: '<script src="https://cdn.shopify.com/s/x.js"></script>' }))).toEqual(["Shopify"]);
  });

  it("reports nothing when there is no fingerprint, rather than guessing", () => {
    expect(detectTechnologies({ html: "<html><body><h1>Plain page</h1><p>Links to wix.com and wordpress.org</p></body></html>", headers: { server: "cloudflare-ish-custom" } })).toEqual([]);
  });
});

describe("mergeTechnologies", () => {
  it("keeps one entry per technology, preferring a sighting with a version, ordered by category", () => {
    const merged = mergeTechnologies([
      [{ name: "jQuery", category: "UI_LIBRARY", version: null, evidence: "jQuery script" }],
      [
        { name: "jQuery", category: "UI_LIBRARY", version: "1.12.4", evidence: "jQuery 1.12.4 script" },
        { name: "WordPress", category: "CMS", version: null, evidence: "wp-content" },
      ],
    ]);
    expect(merged.map(techLabel)).toEqual(["WordPress", "jQuery 1.12.4"]);
  });
});

describe("unsupportedSoftware", () => {
  const php = (version: string): DetectedTechnology => ({ name: "PHP", category: "BACKEND", version, evidence: `Header x-powered-by: PHP/${version}` });
  const now = new Date("2026-12-23T12:00:00Z");

  it("flags PHP branches past their security support date", () => {
    expect(unsupportedSoftware([php("7.4.33")], now)[0]).toMatchObject({ serious: true, text: expect.stringContaining("PHP 7.x") });
    expect(unsupportedSoftware([php("8.1.2")], now)[0].text).toContain("ended on 2025-12-31");
    expect(unsupportedSoftware([php("8.2.10")], now)).toEqual([]); // supported until the end of 2026
    expect(unsupportedSoftware([php("8.2.10")], new Date("2027-01-02T00:00:00Z"))).toHaveLength(1);
  });

  it("flags old WordPress and Drupal versions, and ignores software without a known version", () => {
    const old = unsupportedSoftware(
      [
        { name: "WordPress", category: "CMS", version: "4.9.8", evidence: "generator" },
        { name: "Joomla", category: "CMS", version: "1.5", evidence: "generator" },
        { name: "Drupal", category: "CMS", version: "7", evidence: "x-generator" },
      ],
      now,
    );
    expect(old.map((o) => o.text)).toEqual([expect.stringContaining("WordPress 4.9.8"), expect.stringContaining("Joomla 1.5"), expect.stringContaining("Drupal 7")]);
    expect(unsupportedSoftware([{ name: "PHP", category: "BACKEND", version: null, evidence: "PHPSESSID" }], now)).toEqual([]);
  });
});
