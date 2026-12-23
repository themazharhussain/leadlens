# Local setup

## Requirements

- Node.js 22 or 24 LTS. It also ran on Node 26, though Prisma warns that Node 26 is not officially supported.
- pnpm 12 (`corepack enable`)
- A PostgreSQL database: Neon (recommended), or the local one below.

## 1. Install

```bash
pnpm install              # also runs `prisma generate`
pnpm browsers:install     # Playwright Chromium (~170 MB, once)
```

## 2. Configure `.env`

Create it from the template with `cp .env.example .env`. `.env.example` documents every variable, and `.env` is git-ignored. Only `DATABASE_URL` is required.

| Variable | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | Neon **pooled** connection string |
| `DIRECT_URL` | recommended | Neon **direct** connection string (for migrations) |
| `ANTHROPIC_API_KEY` | no | Leave empty if you use `ant auth login`, or if you want rule-only analyses |
| `ANTHROPIC_MODEL` | no | Default Claude model, `claude-haiku-5-5` unless set. Settings can override it |
| `HUNTER_API_KEY` | no | Needed only for Discover → Search with Hunter |
| `GOOGLE_PLACES_API_KEY` | no | Needed only for Discover → Search with Google Maps. See [API integrations](API_INTEGRATIONS.md#google-places-api-new) for the Google Cloud setup |
| `GOOGLE_PLACES_MONTHLY_LIMIT` | no | LeadLens's own cap on billable Google searches per month. Default `900` |
| `API_HOST` / `API_PORT` | no | Default `127.0.0.1` / `4000` |
| `WEB_ORIGIN` | no | Default `http://localhost:3000` (CORS) |
| `NEXT_PUBLIC_API_URL` | no | Default `http://localhost:4000` |
| `STORAGE_DIR` | no | Default `./storage` |
| `AWS_ENDPOINT_URL_S3`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `S3_BUCKET` | no | S3-compatible bucket such as Neon Object Storage. When all are set, screenshots and reports are uploaded to the bucket and removed from disk; the app reads them from the bucket |
| `PLAYWRIGHT_EXECUTABLE_PATH` | no | Use an installed Chrome instead of Playwright's |

### Neon

1. Create a project at neon.tech and a database called `leadlens`.
2. Under *Connection details*, copy the pooled string into `DATABASE_URL` and the direct string (toggle off pooling) into `DIRECT_URL`. Both need `?sslmode=require`.

### Or: a local PostgreSQL

No Docker is needed:

```bash
pnpm db:local    # starts PostgreSQL on 127.0.0.1:54329 and prints the URL; keep it running
```

Put `postgresql://leadlens:leadlens@127.0.0.1:54329/leadlens` in `DATABASE_URL` and leave `DIRECT_URL` empty. The data lives in `.test-db/`, which is git-ignored.

## 3. Create the tables

```bash
pnpm db:migrate     # prisma migrate deploy; never deletes data
```

## 4. Run

```bash
pnpm dev
```

- Web app: http://localhost:3000
- API: http://localhost:4000 (try `/health`)

Open **Settings** to see whether the database, Claude, Hunter, the browser, storage and the bucket are ready.

## Tests

```bash
pnpm test
```

The API tests start their own embedded PostgreSQL on a random port, apply the migrations, and use fake Claude and Hunter clients and a local fixture website. They need no keys and spend no credits. The crawler tests use the installed Chromium.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "The API isn't running" in the web app | Start it with `pnpm dev`, or check that port 4000 is free |
| Database unavailable | Check `DATABASE_URL`, then run `pnpm db:status` |
| Browser unavailable | `pnpm browsers:install`, or set `PLAYWRIGHT_EXECUTABLE_PATH` |
| An analysis is stuck as running after a crash | It recovers automatically within about 60 s of the API restarting |
| A site can't be analysed: "blocked address" | The URL resolves to a private or internal IP; this is the SSRF guard working |
