import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

/** Walks up from this file to the monorepo root (the folder with pnpm-workspace.yaml). */
function findRepoRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = path.dirname(dir);
  }
  return process.cwd();
}

export const REPO_ROOT = findRepoRoot();

// One .env at the repo root serves both apps. Existing env vars win (tests set their own).
dotenv.config({ path: path.join(REPO_ROOT, ".env"), quiet: true });

const str = (name: string, fallback = ""): string => (process.env[name] ?? fallback).trim();

export const env = {
  get databaseUrl() {
    return str("DATABASE_URL");
  },
  get anthropicApiKey() {
    return str("ANTHROPIC_API_KEY");
  },
  /** Optional default Claude model (one of CLAUDE_MODELS). A model saved in Settings still wins. */
  get anthropicModel() {
    return str("ANTHROPIC_MODEL");
  },
  get hunterApiKey() {
    return str("HUNTER_API_KEY");
  },
  get googlePlacesApiKey() {
    return str("GOOGLE_PLACES_API_KEY");
  },
  /**
   * LeadLens's own cap on billable Google Places searches per calendar month (UTC). Kept below
   * Google's 1,000 free Enterprise requests so searching can't run up a bill.
   */
  get googlePlacesMonthlyLimit() {
    const raw = str("GOOGLE_PLACES_MONTHLY_LIMIT");
    const n = Number(raw);
    return raw !== "" && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 900;
  },
  get host() {
    return str("API_HOST", "127.0.0.1");
  },
  get port() {
    return Number(str("API_PORT", "4000")) || 4000;
  },
  /**
   * When set (on the hosted API), every request except /health must carry this value in the
   * x-leadlens-key header. Only the LeadLens web app, behind Cloudflare Access, knows it.
   */
  get accessKey() {
    return str("API_ACCESS_KEY");
  },
  get webOrigin() {
    return str("WEB_ORIGIN", "http://localhost:3000");
  },
  get storageDir() {
    return str("STORAGE_DIR", "./storage");
  },
  /** S3-compatible bucket (Neon Object Storage). All four must be set for the bucket to be used. */
  get s3() {
    const endpoint = str("AWS_ENDPOINT_URL_S3");
    const bucket = str("S3_BUCKET");
    const accessKeyId = str("AWS_ACCESS_KEY_ID");
    const secretAccessKey = str("AWS_SECRET_ACCESS_KEY");
    return { endpoint, bucket, region: str("AWS_REGION", "us-east-1"), accessKeyId, secretAccessKey, configured: Boolean(endpoint && bucket && accessKeyId && secretAccessKey) };
  },
  get playwrightExecutablePath() {
    return str("PLAYWRIGHT_EXECUTABLE_PATH") || undefined;
  },
  /** Test-only escape hatch so the crawler can reach a local fixture server. Never set this in .env. */
  get allowPrivateTargets() {
    return process.env.LEADLENS_ALLOW_PRIVATE_TARGETS === "1" && process.env.NODE_ENV === "test";
  },
};

export function resolveFromRoot(p: string): string {
  return path.isAbsolute(p) ? p : path.resolve(REPO_ROOT, p);
}
