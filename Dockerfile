# The hosted API (Render). The Playwright image already has Chromium and its system libraries.
FROM mcr.microsoft.com/playwright:v1.66.1-noble
WORKDIR /app
RUN npm install -g pnpm@12.29.0
COPY . .
RUN pnpm install --frozen-lockfile \
  && pnpm build:shared \
  && pnpm db:generate \
  && pnpm --filter @leadlens/api build
ENV NODE_ENV=production \
  API_HOST=0.0.0.0 \
  PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# Migrations run on every start, so a new deploy brings the database up to date first.
CMD ["sh", "-c", "pnpm db:migrate && pnpm --filter @leadlens/api start"]
