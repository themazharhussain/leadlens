# LeadLens

LeadLens is a hobby project: a local tool for finding small businesses whose websites need work. You discover or import businesses, and LeadLens inspects each website in a sandboxed browser, records evidence-backed problems, maps them to services and scores each lead out of 100. Claude can then help you write an outreach email, which you send yourself.

It runs on your own machine. There are no user accounts, nothing is deployed, and no email is ever sent automatically.

![Dashboard](docs/screenshots/dashboard.jpg)

## What it does

| Area | What you get |
| --- | --- |
| **Discovery** | Search Google Maps (Places API) or Hunter.io by country, city, industry and keywords. Google can find businesses with **no website**, which counts a Facebook page or directory listing as no website. A built-in monthly limit keeps Google within its free allowance. You can also add businesses by hand or import a CSV. Duplicates are detected by domain and by normalised name. Results are never invented. |
| **Businesses** | Search, filter, sort and paginate. Bulk status changes, bulk delete and bulk analysis. CSV import and export, notes, and the full status pipeline from *New* to *Converted*. |
| **Website inspection** | Playwright and Cheerio crawl up to N pages and respect robots.txt. They capture desktop, mobile and per-page screenshots, and measure load timing, failed resources, broken links, mobile overflow and technology hints. Every request is checked against SSRF rules. |
| **Automated checks** | 26 deterministic rules, such as no HTTPS, no viewport tag, slow load, broken links, an outdated copyright or no contact form. Each one records its evidence. |
| **Claude analysis** | Optional and configurable. Claude reviews the evidence and screenshots and returns structured JSON, which is validated with Zod before it is saved. Website content is treated as untrusted data. |
| **Opportunities** | Up to 12 service types. An opportunity is kept only when at least one saved finding backs it. |
| **Lead scoring** | Computed by the backend, never by the AI. There are five weighted criteria, each with written reasons, and four bands: High, Medium, Low and Not qualified. |
| **Reports** | A 13-section report per analysis, viewable in the app and exportable as HTML (with screenshots), Markdown or JSON. |
| **Outreach** | Claude writes an email from the real findings. You can regenerate, edit, save, copy and mark it as contacted. Nothing is sent. |
| **Job queue** | A persistent PostgreSQL queue: one browser and one site at a time. You can pause, resume, cancel and retry jobs, see progress, and jobs recover after a restart. |

## Screenshots

These show sample data: made-up "Example" businesses analysed against the small test website in `apps/api/test`, with no API keys set, so they use the automated checks only.

| Business detail | Report |
| --- | --- |
| ![Business detail with opportunities, problems found and lead score](docs/screenshots/business.jpg) | ![13-section website and opportunity report](docs/screenshots/report.jpg) |

| All businesses | Opportunities |
| --- | --- |
| ![Business list with filters, status and scores](docs/screenshots/businesses.jpg) | ![Opportunities, each backed by evidence from the site](docs/screenshots/opportunities.jpg) |

| Qualified leads | Discover |
| --- | --- |
| ![Qualified leads ranked by score](docs/screenshots/leads.jpg) | ![Discover businesses with Google Maps or Hunter](docs/screenshots/discover.jpg) |

| Job queue | Settings |
| --- | --- |
| ![Persistent job queue](docs/screenshots/jobs.jpg) | ![Settings, integrations and scoring weights](docs/screenshots/settings.jpg) |

<p align="center">
  <img src="docs/screenshots/mobile.jpg" alt="Qualified leads on a phone" width="260">
  &nbsp;&nbsp;
  <img src="docs/screenshots/mobile-menu.jpg" alt="Mobile navigation menu" width="260">
</p>

## Stack

- **Monorepo:** a single pnpm workspace with no Turborepo or Nx. It contains `apps/web`, `apps/api` and `packages/shared`.
- **Web (`apps/web`):** Next.js 16 (App Router), TypeScript, Tailwind CSS 4, shadcn/ui, Lucide icons, TanStack Query and Recharts. Runs on `localhost:3000`.
- **API (`apps/api`):** NestJS 12 REST API with Zod validation pipes. Runs on `127.0.0.1:4000` only.
- **Database:** Neon PostgreSQL via Prisma 7 (with the `@prisma/adapter-pg` driver adapter) and migrations.
- **File storage:** screenshots and exported reports go to an S3-compatible bucket (Neon Object Storage) when one is configured. They are written to disk only briefly, then uploaded and removed locally. Without a bucket they stay in `./storage`.
- **Crawling:** Playwright (Chromium) and Cheerio.
- **AI:** the Anthropic TypeScript SDK, with structured outputs. Defaults to Claude Haiku 5.5 to keep token costs low; Sonnet or Opus can be picked in Settings or with `ANTHROPIC_MODEL`.
- **Discovery:** Google Places API (New) and the Hunter.io v2 API.
- **Shared code (`packages/shared`):** Zod schemas, enums and API types used by both apps.

## Quick start

```bash
pnpm install
pnpm browsers:install          # downloads Chromium for Playwright
cp .env.example .env           # a blank .env already exists; fill in DATABASE_URL and DIRECT_URL
pnpm db:migrate                # applies migrations to your database
pnpm dev                       # web on http://localhost:3000, API on http://localhost:4000
```

Claude, Hunter and Google Maps are all optional:

- Without them you can still add or import businesses and run full website inspections. Analyses then use the automated checks only.
- For Claude, either run `ant auth login` or set `ANTHROPIC_API_KEY`.
- For Hunter, set `HUNTER_API_KEY`.
- For Google Maps, set `GOOGLE_PLACES_API_KEY`. The Google Cloud steps are in [docs/API_INTEGRATIONS.md](docs/API_INTEGRATIONS.md#google-places-api-new).
- For the screenshot bucket, set the `AWS_*` variables and `S3_BUCKET`. Without them, files stay on local disk only.

See [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md) for the details, including a local PostgreSQL you can use in place of Neon.

## Scripts (run from the repo root)

| Command | What it does |
| --- | --- |
| `pnpm dev` | Builds the shared package, then runs shared (watch), the API and the web app together. |
| `pnpm build` / `pnpm start` | Production build, then serve both apps. |
| `pnpm test` | Runs all tests: shared, API (unit and integration) and web. They use mocked Claude and Hunter calls, so no paid credits are spent. |
| `pnpm typecheck` | Type-checks every package. |
| `pnpm db:migrate` | Applies pending migrations (`prisma migrate deploy`). Never resets data. |
| `pnpm db:migrate:dev` | Creates a new migration after a schema change (development only). |
| `pnpm db:status` / `pnpm db:studio` | Shows migration status / opens Prisma Studio. |
| `pnpm db:local` | Starts a throwaway local PostgreSQL on port 54329 (optional). |
| `pnpm browsers:install` | Installs Playwright's Chromium. |

## Project structure

```
leadlens/
├── apps/
│   ├── api/                 NestJS API
│   │   ├── src/modules/     businesses, discovery, websites, crawler, analysis, opportunities,
│   │   │                    leads, outreach, jobs, integrations, settings, reports, dashboard
│   │   └── test/            integration tests (embedded Postgres, fixture website, fake Claude/Hunter)
│   └── web/                 Next.js app (app/, components/, hooks/, lib/)
├── packages/shared/         Zod schemas, enums, API types
├── prisma/                  schema.prisma and migrations/
├── storage/                 temporary files before upload; holds everything when no bucket is set
├── docs/                    architecture and design docs
└── scripts/                 local-postgres.mjs
```

## Status

**Verified:**
- **Tests:** API 115/115 (unit tests, plus integration tests against a real embedded PostgreSQL and a real Chromium crawling a local fixture site), shared 25/25, web 10/10. Claude and Hunter are mocked in tests, so running them costs nothing.
- **Live services:** run against a Neon database and a Neon Object Storage bucket, with live Claude (Haiku 5.5) analyses and outreach drafts and live Hunter searches.
- **In the browser:** every page and button was tested by hand at desktop and mobile widths before the current restyle: discovery and import, bulk actions, analyses, reports and exports, outreach drafts, the job queue and settings. After the restyle, the pages were checked again at both widths.

**Known limits:**
- Some sites block automated browsers. LeadLens then marks the analysis as *blocked* and gives no score, rather than guessing.
- Load timings are measured once from your own machine, so treat them as a rough signal.

## Documentation

- [System architecture](docs/SYSTEM_ARCHITECTURE.md)
- [Database design](docs/DATABASE_DESIGN.md)
- [API integrations (Claude, Hunter)](docs/API_INTEGRATIONS.md)
- [Website inspection and SSRF protection](docs/WEBSITE_INSPECTION.md)
- [AI analysis](docs/AI_ANALYSIS.md)
- [Lead scoring](docs/LEAD_SCORING.md)
- [Branding](docs/BRANDING.md)
- [Local setup](docs/LOCAL_SETUP.md)
- [Development roadmap](docs/DEVELOPMENT_ROADMAP.md)

