# API integrations

All three integrations (Claude, Hunter and Google Places) are optional. Their keys are read from `.env` by the API only, and the browser never sees them. Every call is recorded in `ApiUsage`, which the dashboard shows.

## Anthropic Claude

| | |
| --- | --- |
| SDK | `@anthropic-ai/sdk` (TypeScript) |
| Credentials | `ANTHROPIC_API_KEY`, or a profile from `ant auth login`. The client is created with no arguments, so the SDK finds either one. |
| Models | `claude-haiku-5-5` (default, fewest tokens), `claude-sonnet-5-5` or `claude-opus-5-5`. `ANTHROPIC_MODEL` in `.env` sets the default; a model chosen in Settings overrides it. |
| Used for | Website analysis (findings, opportunities, assessment) and outreach drafts. |

**How requests are made**
- Calls use `client.beta.messages.parse()` with `output_config.format` set from a Zod schema (`betaZodOutputFormat`), so the response must match the schema.
- The parsed output is validated again with Zod before anything is saved.
- `effort` is set explicitly: medium for analysis, low for outreach.
- For Opus 5.5 and Sonnet 5.5 (not Haiku 5.5, which has no server-side fallback), the request also enables server-side refusal fallbacks: `betas: ["server-side-fallback-2026-07-01"]` with `fallbacks: "default"`.

**Error handling**
- `stop_reason: "refusal"` and `"max_tokens"` become clear errors.
- Rate limits (429) and API errors become `AiError`.
- A failed AI step never fails the analysis. The rule-based results are still saved, and the analysis shows "AI step failed: …".

**Testing the connection.** *Settings → Integrations → Test* fetches the configured model's details. No tokens are spent.

**Not verified live.** No key was available while building, so the request shape, validation and error paths are covered by tests with a mocked client (`test/ai-and-outreach.spec.ts`).

## Hunter.io (v2)

The capabilities below are taken from Hunter's public API documentation. LeadLens uses only what Hunter actually offers.

| Endpoint | Used for | Cost |
| --- | --- | --- |
| `POST /v2/discover` | Searching companies by headquarters location (country, and city within a country), keywords and industry. Up to 100 results. | Free; paging with `offset` needs a paid plan. |
| `GET /v2/companies/find?domain=` | Optional enrichment: description, industry, location, phone, social handles. | Uses credits. |
| `GET /v2/domain-search?domain=&type=generic` | Optional enrichment: a generic contact email such as info@. | Uses credits. |
| `GET /v2/account` | *Test* button: plan name and credits left. | Free |

Authentication is the `X-API-KEY` header. Hunter limits requests to 5 per second; LeadLens enrichment runs one business at a time.

**How LeadLens maps your filters**
- **Country:** an ISO two-letter code, sent as `headquarters_location.include[].country`.
- **City:** sent together with the country, because Hunter requires a country for city filtering.
- **Industry, category, keywords:** sent as `keywords.include`, matching any of them. Your free text isn't mapped onto Hunter's fixed industry taxonomy, because guessing that mapping would be inaccurate.

**Limitations, also shown in the app**
- Hunter only knows companies that have a domain. Use Google Places for businesses with no website, or add them by hand or by CSV.
- Location is the company's headquarters, not every branch.
- Results are capped at 100 per search on the free plan.

**Not verified live.** No key was available. Request bodies and the response mapping are tested with mocked responses in `test/discovery.spec.ts`.

## Google Places API (New)

Used to find businesses on Google Maps, including ones with no website. LeadLens calls only Text Search.

| Endpoint | Used for | Cost |
| --- | --- | --- |
| `POST https://places.googleapis.com/v1/places:searchText` | Searching by what a business does and where it is. Up to 20 places per page, 3 pages (60 places) per search. | Each page is one request at the **Text Search Enterprise** tier, because the field mask asks for website, phone and rating. Google gives 1,000 free a month, then charges per 1,000. |
| The same endpoint with only `places.id` | The *Test* button in Settings. | IDs-only requests are free and aren't counted. |

Authentication is the `X-Goog-Api-Key` header, and the fields come from the `X-Goog-FieldMask` header (`SEARCH_FIELD_MASK` in `google-places.client.ts`). Adding a field there can raise the price tier.

**Spending safety**
- Every billable request is recorded in `ApiUsage`. Before each request LeadLens checks this month's count against `GOOGLE_PLACES_MONTHLY_LIMIT` (default 900) and refuses to go over. If the limit is hit partway through a search, the results already found are kept.
- The Discover page and Settings show searches used this month.
- Also set a daily quota and a budget alert in Google Cloud (below).

**How LeadLens maps your filters**
- **Industry, category and keywords** become the text query, followed by "in City, Country". Google needs at least one of them.
- **Country** is also sent as `regionCode`. That only biases results, so places in other countries are dropped afterwards.
- **No website only** is applied by LeadLens after each page, since Google can't filter on it.
- **Website:** a Facebook, Instagram or other social page, or a listing such as Linktree, Yell or Checkatrade, is treated as "no website of its own". Social pages are saved under social profiles; listings are noted in the description.
- **Saved fields:** name, primary type (as industry), address, city, country, phone and Google Maps link. Permanently closed places are skipped. Google doesn't return emails.

**Google Cloud setup**
1. Create a project at console.cloud.google.com and turn on billing.
2. In *APIs & Services → Library*, enable **Places API (New)**.
3. In *APIs & Services → Credentials*, create an API key. Under *API restrictions*, allow only Places API (New).
4. In the API's *Quotas* page, set a daily limit on Text Search requests, e.g. 30.
5. In *Billing → Budgets & alerts*, add a small budget with email alerts.
6. Put the key in `.env` as `GOOGLE_PLACES_API_KEY`, restart `pnpm dev`, and press *Test* in Settings.

Google's terms limit how long some Places content may be stored; place IDs can be kept. Check the Google Maps Platform terms if you plan to keep large numbers of records.

Tested with mocked responses in `test/google-places.spec.ts`.

## Adding another discovery provider

Implement `DiscoveryProvider` (`apps/api/src/modules/discovery/discovery-provider.ts`): an `info` object, `isConfigured()`, `search()`, and optional `enrich()` and `usage()`. Then register it in the `DISCOVERY_PROVIDERS` array. The UI reads providers from `GET /discovery/providers`.
