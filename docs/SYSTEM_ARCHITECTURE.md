# System architecture

LeadLens is two processes, a web app and an API, sharing one database. Locally both run on your machine.

```
 Browser ──► Next.js web app (localhost:3000)
                 │  fetch (CORS: localhost:3000 only)
                 ▼
            NestJS API (127.0.0.1:4000) ──► PostgreSQL (Neon, via Prisma)
                 │
                 ├─ Job worker (in-process, polls the AnalysisJob table)
                 │     └─ Crawler ─► Playwright Chromium (one at a time) ─► target website
                 ├─ Anthropic SDK ─► Claude API          (analysis, outreach)
                 ├─ Hunter client ─► api.hunter.io/v2    (discovery, enrichment)
                 ├─ Google Places ─► places.googleapis.com (discovery)
                 └─ Storage ─► ./storage/screenshots, ./storage/reports  (moved to an S3 bucket when configured)
```

## Why this shape

- **No Redis or BullMQ.** Jobs live in PostgreSQL and are claimed with `FOR UPDATE SKIP LOCKED`, so the queue survives restarts with no extra service. See *Job queue* below.
- **One API process.** The worker runs inside the API. One Chromium runs at a time behind a mutex, and one site is analysed at a time.
- **Keys stay server-side.** The web app never sees an API key. It only knows `NEXT_PUBLIC_API_URL`.
- **Shared contract.** `packages/shared` holds the Zod schemas and TypeScript types. The API validates with the same schemas the web forms use.

## API (apps/api)

The API is NestJS, ESM-only. The modules are:

| Module | Responsibility |
| --- | --- |
| `CoreModule` (global) | Prisma, settings, storage, activity log, Anthropic and Hunter clients, browser manager, crawler and job service. Exposes the `CLAUDE_CLIENT_FACTORY` and `HUNTER_FETCH` tokens so tests can swap in fakes. |
| `businesses` | CRUD, filters, facets, bulk actions, CSV import/export, deduplication, notes. |
| `discovery` | A provider interface (`DISCOVERY_PROVIDERS`) with Google Places and Hunter implementations. Search, then a reviewed import. |
| `websites` | URL guard (SSRF rules). |
| `crawler` | `safe-http` (guarded HTTP), robots.txt, extractor (Cheerio), technology detection, browser manager, crawler service. |
| `analysis` | Rule checks, the AI analysis service, the resumable pipeline, analysis endpoints and screenshot serving. |
| `opportunities` | The evidence-backed opportunity engine and listing. |
| `leads` | The scoring function, qualified-lead listing and CSV export. |
| `outreach` | Claude-written drafts: generate, edit, mark as contacted. |
| `jobs` | Queue service, worker, job endpoints. |
| `reports` | Builds the 13-section report and exports HTML, Markdown or JSON to `storage/reports`. |
| `dashboard`, `integrations`, `settings` | Stats, health and integration status, persisted settings. |

Errors always leave the API in one shape: `{ statusCode, error, message, details? }`. `AllExceptionsFilter` handles this, and Zod failures put the field paths in `details`.

## Job queue

- **Claiming.** The worker polls every 2 s. `claimNext()` runs a single SQL statement:
  `UPDATE "AnalysisJob" … WHERE id = (SELECT id … WHERE status='PENDING' ORDER BY "createdAt" FOR UPDATE SKIP LOCKED LIMIT 1)`.
  Two workers can never claim the same job; a test checks this with concurrent claims.
- **Heartbeat.** A running job updates `heartbeatAt` every 10 s.
- **Restart recovery.** On start, and on every poll, `recoverStale()` looks for RUNNING jobs whose heartbeat is older than 60 s.
  - Each such job goes back to PENDING, keeping its `step`.
  - If it has used all `maxAttempts` (3), it is marked FAILED instead.
- **Pause and cancel.** The pipeline calls `checkpoint()` between steps and stops cleanly when a job was paused, cancelled or claimed by someone else.
- **Queue-wide pause.** Stored in `AppSetting` as `queuePaused`.
- **States:** `PENDING → RUNNING → COMPLETED | FAILED`. RUNNING or PENDING can go to `PAUSED` or `CANCELLED`. `PAUSED → PENDING` on resume, and `FAILED`/`CANCELLED → PENDING` on retry.

### Pipeline steps

Each step saves its output and records `job.step`, so a resumed job skips completed work:

1. **prepared:** creates the `WebsiteAnalysis` and `Website` rows.
2. **crawled:** crawl, screenshots, pages. This is the expensive step and is never redone on resume.
3. **rules:** deterministic rule findings.
4. **ai:** Claude findings and assessment. Skipped when Claude is not configured or is disabled; a failure is recorded and the pipeline continues.
5. **opportunities:** the evidence-backed opportunities.
6. **scored:** `LeadScore`, then the business status (Qualified or Not qualified), score and priority, plus any email, phone or social profile links found on the site.

Every step deletes and recreates its own rows, so running it twice is safe.

## Web (apps/web)

- **Rendering.** The App Router with client components that fetch from the API through TanStack Query. Pages poll while work is in progress, such as running jobs or businesses being analysed.
- **URL state.** Filters, sorting and paging live in the query string (`useUrlState`), so views can be bookmarked and survive a reload.
- **Design.** shadcn/ui components restyled with the LeadLens tokens (see [BRANDING.md](BRANDING.md)).
- **States.** Every list has loading, empty and error states. When the API is down, pages say how to start it.

## Hosted mode

The same code can run online. The differences:

- The browser calls `/api/*` on the web app's own domain. `apps/web/proxy.ts` forwards those requests to the private API (`API_ORIGIN`), adds the shared `x-leadlens-key`, and strips the viewer's cookies and access headers.
- With `API_ACCESS_KEY` set, the API rejects every request except `/health` that lacks a valid key, and rate-limits per IP.
- LeadLens has no login of its own, so the whole site must sit behind an access layer such as Cloudflare Access.
