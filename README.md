# LeadLens

LeadLens is a hobby project: a local tool for finding small businesses whose websites need work. You discover or import businesses, and LeadLens inspects each website in a sandboxed browser, records evidence-backed problems, maps them to services and scores each lead out of 100. Claude can then help you write an outreach email, which you send yourself.

It runs on your own computer: clone it, point it at a PostgreSQL database and start it. The guide below takes about ten minutes. There are no user accounts, and no email is ever sent automatically. API keys for Claude, Google Maps and Hunter are optional; without them you can still add businesses and run full website inspections.

![Dashboard](docs/screenshots/dashboard.jpg)

## What it does

| Area | What you get |
| --- | --- |
| **Discovery** | Search Google Maps (Places API) or Hunter.io by country, city, industry and keywords. Google can find businesses with **no website**, which counts a Facebook page or directory listing as no website. A built-in monthly limit keeps Google within its free allowance. You can also add businesses by hand or import a CSV. Duplicates are detected by domain and by normalised name. Results are never invented. |
| **Businesses** | Search, filter, sort and paginate. Bulk status changes, bulk delete and bulk analysis. CSV import and export, notes, and the full status pipeline from *New* to *Converted*. |
| **Website inspection** | Playwright and Cheerio crawl up to N pages and respect robots.txt. They capture desktop, mobile and per-page screenshots, and measure load timing, failed resources, broken links and mobile overflow. They also detect the technologies a site is built with (CMS, framework, shop platform, server and versions, each with its evidence) and save any social profile links found on the site. Every request is checked against SSRF rules. |
| **Automated checks** | 28 deterministic rules, such as no HTTPS, no viewport tag, slow load, broken links, an outdated copyright, no contact form or out-of-support PHP or WordPress. Each one records its evidence. |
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

## Run it on your computer

These steps were checked on a fresh clone with no API keys: install, local database, migrations, `pnpm dev`, a full website analysis and the test suite. They were run on Linux; macOS should work the same way. Windows is untested, so WSL 2 is the safest option there.

### 1. Requirements

| Tool | Version | Notes |
| --- | --- | --- |
| [Node.js](https://nodejs.org) | 22 or 24 (LTS) | Newer versions run, but Prisma doesn't officially support them yet. |
| [pnpm](https://pnpm.io) | 12 | `corepack enable` picks the version pinned in `package.json`, or install it with `npm install -g pnpm`. |
| Git | any | |
| A PostgreSQL database | any recent version | Step 4 gives you a local one with no install, or you can use a free [Neon](https://neon.tech) database. |

No Docker is needed. Chromium for the crawler is downloaded in step 2 (about 170 MB).

### 2. Clone and install

```bash
git clone https://github.com/themazharhussain/leadlens.git
cd leadlens
pnpm install                 # also generates the Prisma client
pnpm browsers:install        # downloads Chromium for Playwright
```

On a bare Linux machine Chromium may also need system libraries. If an analysis fails with a "missing library" error, run:

```bash
pnpm --filter @leadlens/api exec playwright install --with-deps chromium
```

### 3. Create your `.env`

```bash
cp .env.example .env
```

`.env` is git-ignored, and one file in the repo root serves both apps. `.env.example` explains every variable. Only the database URL is required, which you set in the next step.

### 4. Set up a database

**Option A: local PostgreSQL (quickest, nothing to sign up for).** In a separate terminal, run:

```bash
pnpm db:local                # starts PostgreSQL on 127.0.0.1:54329 and prints its URL
```

Keep it running while you use LeadLens. Then in `.env` set:

```bash
DATABASE_URL="postgresql://leadlens:leadlens@127.0.0.1:54329/leadlens"
DIRECT_URL=""
```

The data lives in `.test-db/` (git-ignored), so it survives restarts. To use another port, run `pnpm db:local 54400` and change the URL to match.

**Option B: Neon (hosted, free tier).** Create a project and a database called `leadlens`. Copy the **pooled** connection string into `DATABASE_URL` and the **direct** one (pooling off) into `DIRECT_URL`. Both need `?sslmode=require`.

Any other PostgreSQL works too: put its URL in `DATABASE_URL` and leave `DIRECT_URL` empty.

Then create the tables:

```bash
pnpm db:migrate              # applies migrations; never deletes data
```

### 5. Start it

```bash
pnpm dev
```

- Web app: http://localhost:3000
- API: http://localhost:4000 (check http://localhost:4000/health)

Open **Settings** in the app to see which parts are ready: database, browser, storage, Claude, Hunter and Google Maps. Then add a business with a website from **Businesses**, open it and click **Analyse website** to try it.

> **Don't share a database with another running copy.** The analysis queue lives in the database, so two copies of the API on the same database will take each other's jobs. If you must point a local copy at a shared database, start it with `LEADLENS_DISABLE_WORKER=1 pnpm dev`, which runs everything except the job worker.

### 6. Optional: API keys

Everything below is optional. Add a key to `.env` and restart `pnpm dev`.

| Feature | What to set | Without it |
| --- | --- | --- |
| Claude analysis and outreach emails | `ant auth login` (Anthropic CLI), or `ANTHROPIC_API_KEY` | Analyses use the 28 automated checks only. Writing outreach emails needs Claude. |
| Discover with Google Maps | `GOOGLE_PLACES_API_KEY` ([setup steps](docs/API_INTEGRATIONS.md#google-places-api-new)) | Use Hunter, CSV import or add businesses by hand. |
| Discover with Hunter.io | `HUNTER_API_KEY` | As above. |
| Screenshots in an S3 bucket | `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `S3_BUCKET` | Files are kept in `./storage` on disk. |
| Use your own Chrome | `PLAYWRIGHT_EXECUTABLE_PATH` | Playwright's Chromium is used. |

Google Maps searches are billable after Google's free allowance. LeadLens stops at `GOOGLE_PLACES_MONTHLY_LIMIT` searches a month (default 900) to stay inside it.

### Troubleshooting

| Problem | Fix |
| --- | --- |
| The web app says the API isn't running | Check the `pnpm dev` output for an API error. Make sure port 4000 is free. |
| "Database unavailable" | Check `DATABASE_URL`. With option A, make sure `pnpm db:local` is still running. Then run `pnpm db:status`. |
| "Browser unavailable" or an analysis fails at once | Run `pnpm browsers:install`, or the `--with-deps` command in step 2. |
| Port 3000 or 4000 already in use | Stop the other program, or change `API_PORT`, `NEXT_PUBLIC_API_URL` and `WEB_ORIGIN` in `.env` (the web port is set in `apps/web/package.json`). |
| A site gives "blocked address" | The URL points to a private or internal address. That's the SSRF guard working as intended. |
| An analysis is stuck as running after a crash | It recovers on its own about 60 seconds after the API restarts. |

More detail is in [docs/LOCAL_SETUP.md](docs/LOCAL_SETUP.md).

## Scripts (run from the repo root)

| Command | What it does |
| --- | --- |
| `pnpm dev` | Builds the shared package, then runs shared (watch), the API and the web app together. |
| `pnpm build` / `pnpm start` | Production build, then serve both apps. |
| `pnpm test` | Runs every test suite: shared, API and web. Needs no keys and no database (see below). |
| `pnpm typecheck` | Type-checks every package. |
| `pnpm --filter @leadlens/web lint` | Lints the web app. |
| `pnpm db:migrate` | Applies pending migrations (`prisma migrate deploy`). Never resets data. |
| `pnpm db:migrate:dev` | Creates a new migration after you change `prisma/schema.prisma`. |
| `pnpm db:status` / `pnpm db:studio` | Shows migration status / opens Prisma Studio to browse the data. |
| `pnpm db:local [port]` | Starts a local PostgreSQL (default port 54329). |
| `pnpm browsers:install` | Installs Playwright's Chromium. |

## Tests

```bash
pnpm test
```

The API tests start their own throwaway PostgreSQL on a random port and apply the migrations. They crawl a small fixture website served locally with real Chromium, and use fake Claude, Hunter and Google clients. They need no `.env` and no keys, never touch your own database and cost nothing.

## Stack

- **Monorepo:** a single pnpm workspace with no Turborepo or Nx. It contains `apps/web`, `apps/api` and `packages/shared`.
- **Web (`apps/web`):** Next.js 16 (App Router), TypeScript, Tailwind CSS 4, shadcn/ui, Lucide icons, TanStack Query and Recharts. Client-rendered. Runs on `localhost:3000`.
- **API (`apps/api`):** NestJS REST API with Zod validation. Runs on `127.0.0.1:4000`.
- **Database:** PostgreSQL via Prisma 7 (with the `@prisma/adapter-pg` driver adapter) and migrations.
- **File storage:** screenshots and exported reports go to `./storage`, or to an S3-compatible bucket when one is configured.
- **Crawling:** Playwright (Chromium) and Cheerio.
- **AI:** the Anthropic TypeScript SDK, with structured outputs. Defaults to Claude Haiku 5.5 to keep costs low; Sonnet or Opus can be picked in Settings or with `ANTHROPIC_MODEL`.
- **Discovery:** Google Places API (New) and the Hunter.io v2 API.
- **Shared code (`packages/shared`):** Zod schemas, enums and API types used by both apps. Build it with `pnpm build:shared`; `dev`, `test` and `typecheck` already do.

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
├── storage/                 screenshots and reports when no bucket is set
├── docs/                    architecture and design docs
└── scripts/                 local-postgres.mjs
```

## Hosting your own copy

Local use needs none of this. To put LeadLens online for yourself:

- **API:** build the root `Dockerfile` (it uses the Playwright image and runs migrations on start) on any container host. Run a single instance.
- **Web:** `apps/web` deploys to Cloudflare Workers with OpenNext (`cd apps/web && pnpm deploy`), or to any Next.js host.
- **Protect it.** LeadLens has no login of its own. Put the whole site behind an access layer such as Cloudflare Access. Set `API_ACCESS_KEY` on the API, and set `API_ORIGIN` and the same `API_ACCESS_KEY` on the web app, so the web proxy is the only thing that can call the API. `.env.example` explains both.

## Status

**Verified:**
- **Tests:** the full suite passes: shared, web and API, including integration tests against a real embedded PostgreSQL and a real Chromium crawling a local fixture site.
- **Live services:** run against Neon PostgreSQL and an S3-compatible bucket, with live Claude analyses and outreach drafts, and live Google Maps and Hunter searches.
- **In the browser:** every page and button was tested by hand at desktop and mobile widths.

**Known limits:**
- Some sites block automated browsers. LeadLens then marks the analysis as *blocked* and gives no score, rather than guessing.
- Load timings are measured once from your own machine, so treat them as a rough signal.

## Documentation

- [System architecture](docs/SYSTEM_ARCHITECTURE.md)
- [Database design](docs/DATABASE_DESIGN.md)
- [API integrations (Claude, Google Maps, Hunter)](docs/API_INTEGRATIONS.md)
- [Website inspection and SSRF protection](docs/WEBSITE_INSPECTION.md)
- [AI analysis](docs/AI_ANALYSIS.md)
- [Lead scoring](docs/LEAD_SCORING.md)
- [Branding](docs/BRANDING.md)
- [Local setup](docs/LOCAL_SETUP.md)
- [Development roadmap](docs/DEVELOPMENT_ROADMAP.md)

