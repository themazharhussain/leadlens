# Development roadmap

## Milestones

| # | Milestone | Status |
| --- | --- | --- |
| 1 | Monorepo, shared package, Prisma schema and migration, settings, health | Done |
| 2 | Business management: CRUD, filters, bulk actions, CSV import/export, deduplication | Done |
| 3 | Discovery: provider interface, Hunter discover and enrichment, manual and CSV entry | Done (Hunter not verified live) |
| 4 | Website inspector: guarded HTTP, robots.txt, Playwright crawl, screenshots, rule checks | Done |
| 5 | Claude analysis with validated structured output, and the opportunity engine | Done (Claude not verified live) |
| 6 | Backend lead scoring, qualified leads, persistent job queue with recovery, reports | Done |
| 7 | Outreach generator: generate, regenerate, edit, copy, mark contacted | Done (Claude not verified live) |
| 8 | Web app with portfolio branding, dashboard and charts, documentation | Done |

## Before relying on it with real data

1. Point `.env` at a Neon database and run `pnpm db:migrate`.
2. Add `ANTHROPIC_API_KEY` (or `ant auth login`). Run one analysis and one outreach draft, and read the results.
3. Add `HUNTER_API_KEY`. Run one small search (`maxResults` 5) and import one result with enrichment off.

## Possible next steps

- **More discovery providers.** Add them behind the existing `DiscoveryProvider` interface, such as a places API for businesses without websites, but only providers whose terms allow this use.
- **Scheduled re-analysis.** Re-run analyses of qualified leads every N weeks and show what changed.
- **Lighthouse metrics.** Add Lighthouse in the crawl, next to the single-run timing.
- **PDF export.** Export reports as PDF; the HTML export prints well already.
- **Usage cost.** Estimate cost per Claude call from the token counts in `ApiUsage`.
- **Outreach follow-ups.** Track replies and follow-up reminders. Sending would still be up to you.

## Out of scope by design

Authentication, Redis/BullMQ, deployment, automated email sending and cloud screenshot storage are out of scope. LeadLens is a single-user local tool.
