# CLAUDE.md

Guidance for Claude Code (and any contributor) working in this repository. Read this before making changes.

## What LeadLens is

LeadLens is a tool for finding small businesses whose websites need work. You discover or import
businesses; LeadLens inspects each website in a sandboxed headless browser, records evidence-backed
problems, maps them to services, and scores each lead out of 100. Claude can then draft an outreach
email from the real findings, which the user sends themselves. **Nothing is emailed or published by
the app itself.**

## Layout

A pnpm + Turbo-style monorepo (workspaces in `pnpm-workspace.yaml`):

- `apps/web` — Next.js (see `apps/web/AGENTS.md`: this Next.js version has breaking changes, read its
  bundled docs before writing framework code). Client-rendered UI. Runs on `localhost:3000`.
- `apps/api` — NestJS (ESM) + Prisma 7 + Postgres (Neon). The crawler uses Playwright/Chromium. Runs
  on `127.0.0.1:4000`.
- `packages/shared` — Zod schemas, enums and shared types used by both apps. **Build it first**
  (`pnpm build:shared`); the dev/test/build scripts already do.

## Commands

| Task | Command |
|------|---------|
| Install browsers (once) | `pnpm browsers:install` |
| Run everything | `pnpm dev` (shared + api + web) |
| Typecheck | `pnpm typecheck` |
| Tests | `pnpm test` (shared, web, api) |
| Apply migrations | `pnpm db:migrate` (deploy) / `pnpm db:migrate:dev` (new) |

Run `pnpm typecheck` and `pnpm test` before committing. Add or update a test with any behaviour change.

## How it's deployed

- **API** → Render, from the `Dockerfile` (Playwright base image). Migrations run on every start.
  Single instance.
- **Web** → Cloudflare Workers via OpenNext (`cd apps/web && pnpm deploy`). Custom domain only
  (`workers_dev` / `preview_urls` are off).
- **Cloudflare Access** sits in front of the whole site and is the real user authentication.
- The browser calls `/api/*` on the same origin; `apps/web/proxy.ts` forwards to the private API and
  adds the shared key. See `.env.example` for config (note: `API_ACCESS_KEY` and `API_ORIGIN` are set
  as Worker/Render secrets, not committed).

## Security rules — keep these invariants

This app fetches attacker-influenced URLs (any website it's told to inspect) and runs a real browser,
so these are not optional. If a change touches one of these areas, preserve the guarantee and add a test.

1. **SSRF guard on every outbound fetch.** All URLs the crawler touches must go through
   `apps/api/src/modules/websites/url-guard.ts`. Only `http(s)`, standard web ports, no credentials in
   the URL; blocked hostnames (localhost/`.internal`/metadata) and every **resolved** address must be
   public unicast. Redirects are re-checked per hop.
2. **Pin DNS between check and connect.** Use `safeRequest` (`crawler/safe-http.ts`), whose
   `guardedLookup` filters addresses at connect time, so DNS rebinding can't swap a public IP for a
   private one. In the browser route handler, fetch **every GET** (documents *and* sub-resources)
   through `safeRequest` and `route.fulfill` — never `route.continue()` a GET, which would let Chromium
   re-resolve the host independently.
3. **The hosted API trusts only `x-leadlens-key`.** The `requireAccessKey` middleware and the per-IP
   `rateLimit` guard the API when `API_ACCESS_KEY` is set. Don't add an auth path that bypasses them.
   Keep the key comparison hashed + timing-safe, and keep it checking every key in the list without
   short-circuiting (`API_ACCESS_KEY` is comma-separated to allow zero-downtime rotation). `/health`
   stays open for the platform. The key is the sole gate at the origin — pair it with Cloudflare
   Authenticated Origin Pulls (mTLS) so Render only accepts traffic from Cloudflare.
4. **The web proxy must not forward the viewer's session.** `proxy.ts` strips `cookie`, `authorization`
   and `cf-access-*` before calling the API. Don't reintroduce them.
5. **Escape all user/site-derived text in generated HTML.** The report builder
   (`reports/reports.service.ts`) uses `esc()` for text and `safeHref()` (http(s) only) for links.
   Never interpolate business names, URLs, AI output or evidence into HTML without them.
6. **Confine file paths.** Storage reads/writes go through `StorageService.confine()`, which keeps
   paths inside the storage root. Serve stored files by DB id, never by a client-supplied path.
7. **Neutralise CSV formulas** on export (`common/csv.ts`) and quote every cell.

## Project rules (from the original spec)

- Do not deploy, purchase services, or fabricate API capabilities.
- Do not expose secrets. Secrets live only in the git-ignored `.env` (or host secrets). Never print,
  paste, or commit them; mask them in output.
- Do not generate fake business records, reviews, or ratings. Discovery and analysis results come from
  real APIs and the real crawl — never invented.
- Do not claim a feature works without testing it.
- Never reset an existing database without approval. Additive migrations are fine.

## Conventions

- Commit and push only when asked. Branch before committing on `main` if asked to commit there.
- **Never add Claude/AI attribution or `Co-Authored-By` to commits or PRs.**
- Keep the repo free of personal references (names, portfolios, private emails): the repo is public.
