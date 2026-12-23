# Database design

PostgreSQL (Neon, or any PostgreSQL including the local one from `pnpm db:local`), managed with Prisma 7. The schema is in `prisma/schema.prisma`, and migrations are in `prisma/migrations/`.

## Connections

| Variable | Used by | Neon value |
| --- | --- | --- |
| `DATABASE_URL` | The running API (`PrismaPg` adapter, pool max 5) | The **pooled** connection string (host contains `-pooler`) |
| `DIRECT_URL` | `prisma migrate` (via `prisma.config.ts`) | The **direct** connection string |

`prisma.config.ts` falls back to `DATABASE_URL` when `DIRECT_URL` is empty. That suits a local PostgreSQL.

## Models

| Model | Purpose | Notes |
| --- | --- | --- |
| `Business` | A company you may contact | `domain` is unique and nullable. `nameKey` (a normalised name plus city) is used for deduplication. Holds the denormalised `leadScore`, `leadPriority`, `latestAnalysisId` and `lastAnalysedAt` for fast listing. |
| `BusinessSource` | Where a business came from (HUNTER, MANUAL, CSV) | `externalId`, `query` and `raw` keep the provider payload for traceability. |
| `BusinessNote` | Free-text notes | |
| `Website` | A website URL for a business | Unique on `(businessId, url)`. Stores reachability, HTTPS and the final URL. |
| `WebsiteAnalysis` | One inspection run | Status, AI status and error, `crawlSummary` (JSON), `aiAssessment` (JSON), model and timings. |
| `WebsitePage` | One crawled page | Title, meta, headings, links, images, contacts, navigation and signals (JSON). |
| `Screenshot` | A stored image | `filePath` is relative to the storage root: `screenshots/{businessId}/{analysisId}/…`. Kind is DESKTOP, MOBILE or PAGE. |
| `WebsiteIssue` | A finding | Source is RULE or AI. Required evidence, plus evidence URL, screenshot, recommendation, suggested service and confidence (0–1). |
| `Opportunity` | A service fit | Unique on `(analysisId, service)`. Stores `issueIds` and an `evidence` snapshot. |
| `LeadScore` | Score per analysis | `total`, `priority`, `breakdown` (JSON criteria with reasons) and the `weights` used. |
| `AnalysisJob` | A queue entry | Status, step, progress, attempts, `lockedBy`, `heartbeatAt`. |
| `OutreachDraft` | An email draft | Status is DRAFT, SAVED or CONTACTED. Stores the model used and the issue ids it cites. |
| `ApiUsage` | One external API call | Provider, operation, tokens and success. Has no foreign key, so usage history outlives deleted businesses. |
| `AppSetting` | Key/value settings | `settings` (validated JSON) and `queuePaused`. |
| `ActivityLog` | The dashboard activity feed | Also has no foreign key. |

## Relationships and deletion

Everything that belongs to a business (sources, notes, websites, analyses, pages, screenshots, issues, opportunities, scores, jobs and drafts) cascades when the business is deleted. Screenshot files are removed from disk by the API in the same operation. `ApiUsage` and `ActivityLog` keep `businessId` as a plain column, so audit history survives.

## Indexes

Indexes cover what the UI filters and sorts on: business `status`, `industry`, `(country, city)`, `leadScore`, `createdAt`, `nameKey`; issue `(category, severity)`; opportunity `service` and `priority`; job `(status, createdAt)`; and per-business time-ordered indexes on analyses, scores, notes and drafts.

## Deduplication

When a business is created, from any source:

1. If a domain is present, it is normalised (`www.` stripped, lowercased) and matched exactly.
2. Otherwise `nameKey` is matched. `nameKey` is the name lowercased and stripped of accents, punctuation and legal suffixes (Ltd, LLC, GmbH…), with `&` turned into `and`, then combined with the city.

Imports report duplicates instead of failing, including rows that appear twice in the same file.

## Migrations and safety

- `pnpm db:migrate` runs `prisma migrate deploy`, which only applies pending migrations.
- `pnpm db:migrate:dev` is for creating new migrations during development.
- The project never runs `migrate reset`, `db push --force-reset` or anything else that drops data. Resetting a database requires your explicit decision.
- The tests use their own throwaway embedded PostgreSQL on a random port. They never touch the database in your `.env`.
