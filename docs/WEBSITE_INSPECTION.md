# Website inspection

Each analysis crawls a business website with Playwright (Chromium) and Cheerio. It runs one site at a time and launches a fresh browser per job, which closes afterwards.

## What is collected

| Data | How |
| --- | --- |
| Reachability, HTTP status, redirect chain | `safe-http` request, with each redirect validated |
| HTTPS, and whether HTTP redirects to HTTPS | Probe of `http://` and `https://`. If HTTPS fails, the site is retried over HTTP and the SSL error is recorded. |
| robots.txt | Fetched and parsed; disallowed pages and links are skipped |
| Pages (up to *Pages per site*, to *Link depth*) | Breadth-first crawl over ranked internal links (contact, about, services and similar first) |
| Per page | Title, meta description, h1–h3, word count, text excerpt, internal and external links, images and missing alt text, emails, phones, forms, social links, navigation, signals (booking, shop, chat, analytics…) |
| Desktop screenshot | 1366×768 viewport, full page clipped to *Max height*, JPEG |
| Mobile screenshot and metrics | 390×844 at DPR 2: viewport tag, layout width, horizontal overflow, share of small text |
| Performance | Navigation timing (TTFB, DOMContentLoaded, load), request count, bytes transferred |
| Failed resources, console errors | Captured from the page |
| Broken links | Up to *Links to check*, three at a time. HEAD, falling back to GET; 401, 403 and 429 are not counted as broken. |
| Technologies | `tech-detect.ts` reads the markup, response headers, cookies and runtime globals (for example `window.React`). Each result has a name, a category (CMS, site builder, shop, framework, library, server, CDN, analytics…), a version when one is visible, and the evidence it was found from. |
| Copyright year | From the footer text |

Screenshots are stored at `storage/screenshots/{businessId}/{analysisId}/`. The API serves them from `GET /screenshots/:id`, and paths are checked to stay inside the storage root. With an S3-compatible bucket configured (such as Neon Object Storage), each screenshot is uploaded under the same key and the local copy is then deleted, so the bucket is where files live; the API reads them straight from the bucket. If an upload fails, the file is kept on disk and still served from there. Deleting an analysis or business removes its bucket objects too.

## Automated rule checks

There are 28 rules. Every finding has a title, a description, a category, a severity, evidence text, an evidence URL, a recommendation, a suggested service and a confidence value.

`no-website`, `domain-not-resolving`, `site-unreachable`, `homepage-error-status`, `no-https`, `http-not-redirected`, `no-viewport-meta`, `mobile-horizontal-scroll`, `mobile-small-text`, `slow-load`, `heavy-page`, `broken-links`, `broken-images`, `broken-assets`, `console-errors`, `missing-title`, `missing-meta-description`, `images-missing-alt`, `thin-homepage`, `outdated-copyright`, `outdated-technology`, `unsupported-software`, `no-contact-method`, `no-contact-form`, `no-online-booking`, `no-online-shop`, `no-chat-support`.

Some rules are conditional. For example:
- `no-online-booking` only fires for industries that take bookings, such as salons, clinics and restaurants.
- `slow-load` states that it was measured once, from this computer.
- `unsupported-software` fires only when a version is visible: PHP past its end of security support, WordPress below 6, Joomla below 4 or Drupal 9 and older.

## Saved to the business

After an analysis, an email or phone number found on the site fills in the business's empty fields. Social profile links (Facebook, Instagram, X, LinkedIn, YouTube, TikTok) are saved for networks the business has no link for yet. Share buttons, single posts, login pages and bare network homepages are ignored.

## SSRF protection

The crawler fetches URLs that come from third-party data, so every request is checked.

1. **URL guard (`url-guard.ts`), run before anything is fetched:**
   - **Scheme, credentials and port:** only `http` and `https`; no user or password in the URL; ports limited to 80, 443, 8080 and 8443.
   - **Blocked hostnames:** `localhost`, `*.local`, `*.internal`, `metadata.google.internal` and similar.
   - **Every resolved address must be public unicast.** Literal IPs and every address DNS returns are checked with `ipaddr.js`. Private, loopback, link-local, CGNAT, multicast and reserved ranges are rejected, including IPv4-mapped IPv6.
   - **Cloud metadata addresses** (`169.254.169.254`, `fd00:ec2::254` and others) are always blocked.
2. **Connect-time check (`safe-http.ts`).** The socket's own DNS lookup is replaced with a guarded lookup that filters out private addresses. This stops DNS rebinding, where a name resolves to a public IP at check time and a private one at connect time.
3. **Redirects are followed by hand.** Each hop is validated again, with a maximum of 5 hops.
4. **Limits.** Timeouts (*Page timeout*) and a response size cap.
5. **Inside Chromium.**
   - `context.route('**')` sees every request the page makes.
   - Every GET, documents and sub-resources alike, is checked against the guard, then fetched by `safeRequest` one hop at a time and handed to the browser with `route.fulfill`. Chromium never resolves a host itself, so DNS rebinding can't slip in, and every redirect is validated.
   - Other methods (such as a form POST) are checked against the guard and then allowed.
   - Media and websockets are blocked, and each context is capped at 600 requests.

A test-only escape hatch, `LEADLENS_ALLOW_PRIVATE_TARGETS=1`, lets the integration tests crawl a fixture site on 127.0.0.1. It is honoured only when `NODE_ENV=test`.

## Politeness

- The User-Agent identifies the tool: `LeadLens/0.1 (website audit)`.
- robots.txt is respected by default; you can turn this off in Settings, but that isn't recommended.
- The crawl reads a handful of pages per site, one site at a time.

## Tests

- `test/crawler.spec.ts` crawls a local fixture site with real Chromium. The fixture is a dated bakery site with a robots-disallowed page, a 301, a 404, a broken image, a 1300px-wide layout and a prompt-injection string.
- `src/modules/websites/url-guard.spec.ts` covers the SSRF rules.
- `src/modules/crawler/extractor.spec.ts` covers extraction, social profile links and robots.txt.
- `src/modules/crawler/tech-detect.spec.ts` covers technology detection.
