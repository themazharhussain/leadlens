# Development roadmap

## Milestones

| # | Milestone | Status |
| --- | --- | --- |
| 1 | Monorepo, shared package, Prisma schema and migration, settings, health | Done |
| 2 | Business management: CRUD, filters, bulk actions, CSV import/export, deduplication | Done |
| 3 | Discovery: provider interface, Google Maps and Hunter search, Hunter enrichment, manual and CSV entry | Done |
| 4 | Website inspector: guarded HTTP, robots.txt, Playwright crawl, screenshots, rule checks | Done |
| 5 | Claude analysis with validated structured output, and the opportunity engine | Done |
| 6 | Backend lead scoring, qualified leads, persistent job queue with recovery, reports | Done |
| 7 | Outreach generator: generate, regenerate, edit, copy, mark contacted | Done |
| 8 | Web app with LeadLens branding, dashboard and charts, documentation | Done |
| 9 | Technology detection with evidence, unsupported-software check, saved social links | Done |
| 10 | Optional hosting: Docker API, Cloudflare Workers web app, shared-key proxy, S3-compatible storage | Done |

## Before relying on it with real data

1. Point `.env` at a database you keep (Neon or your own PostgreSQL) and run `pnpm db:migrate`.
2. Add `ANTHROPIC_API_KEY` (or `ant auth login`). Run one analysis and one outreach draft, and read the results.
3. Add a Google Places or Hunter key. Run one small search and import one result before searching at scale.

## Possible next steps

- **More discovery providers.** Add them behind the existing `DiscoveryProvider` interface, but only providers whose terms allow this use.
- **Competitor comparison.** Analyse a few nearby competitors and show where the lead's site falls behind.
- **Google Sheets export.** Write the qualified leads to a shared Google Sheet.
- **Scheduled re-analysis.** Re-run analyses of qualified leads every N weeks and show what changed.
- **Lighthouse metrics.** Add Lighthouse in the crawl, next to the single-run timing.
- **PDF export.** Export reports as PDF; the HTML export prints well already.
- **Usage cost.** Estimate cost per Claude call from the token counts in `ApiUsage`.
- **Outreach follow-ups.** Track replies and follow-up reminders. Sending would still be up to you.

## Out of scope by design

Built-in user accounts, Redis/BullMQ and automated email sending are out of scope. LeadLens is a single-user tool: run it locally, or host it behind an access layer such as Cloudflare Access.
