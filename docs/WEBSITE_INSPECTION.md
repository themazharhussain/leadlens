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
| Technology hints, copyright year | From markup (e.g. jQuery version, page builders) and the footer text |

Screenshots are stored at `storage/screenshots/{businessId}/{analysisId}/`. The API serves them from `GET /screenshots/:id`, and paths are checked to stay inside the storage root. With a bucket configured (Neon Object Storage), each screenshot is uploaded under the same key and the local copy is then deleted, so the bucket is where files live; the API reads them straight from the bucket. If an upload fails, the file is kept on disk and still served from there. Deleting an analysis or business removes its bucket objects too.

## Automated rule checks

There are 26 rules. Every finding has a title, a description, a category, a severity, evidence text, an evidence URL, a recommendation, a suggested service and a confidence value.

`no-website`, `domain-not-resolving`, `site-unreachable`, `homepage-error-status`, `no-https`, `http-not-redirected`, `no-viewport-meta`, `mobile-horizontal-scroll`, `mobile-small-text`, `slow-load`, `heavy-page`, `broken-links`, `broken-images`, `broken-assets`, `console-errors`, `missing-title`, `missing-meta-description`, `images-missing-alt`, `thin-homepage`, `outdated-copyright`, `outdated-technology`, `no-contact-method`, `no-contact-form`, `no-online-booking`, `no-online-shop`, `no-chat-support`.

Some rules are conditional. For example:
- `no-online-booking` only fires for industries that take bookings, such as salons, clinics and restaurants.
- `slow-load` states that it was measured once, from this computer.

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
   - Page documents are fetched by `safeRequest` one hop at a time and handed to the browser with `route.fulfill`, so every redirect a page triggers is validated too.
   - Sub-resources are checked against the guard.
   - Media and websockets are blocked, and each context is capped at 600 requests.

A test-only escape hatch, `LEADLENS_ALLOW_PRIVATE_TARGETS=1`, lets the integration tests crawl a fixture site on 127.0.0.1. It is honoured only when `NODE_ENV=test`.

## Politeness

- The User-Agent identifies the tool: `LeadLens/0.1 (website audit)`.
- robots.txt is respected by default; you can turn this off in Settings, but that isn't recommended.
- The crawl reads a handful of pages per site, one site at a time.

## Tests

- `test/crawler.spec.ts` crawls a local fixture site with real Chromium. The fixture is a dated bakery site with a robots-disallowed page, a 301, a 404, a broken image, a 1300px-wide layout and a prompt-injection string.
- `src/modules/websites/url-guard.spec.ts` covers the SSRF rules.
- `src/modules/crawler/extractor.spec.ts` covers extraction and robots.txt.
