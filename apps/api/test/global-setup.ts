import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import type { TestProject } from "vitest/node";

/**
 * Starts a throwaway PostgreSQL for the test run and applies the real migrations to it.
 * Tests never touch Neon and never need paid API credits.
 */
let pg: EmbeddedPostgres | null = null;
let tmpRoot = "";

export async function setup(project: TestProject) {
  const repoRoot = path.resolve(import.meta.dirname, "../../..");
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "leadlens-test-"));
  const port = 55000 + Math.floor(Math.random() * 3000);
  pg = new EmbeddedPostgres({ databaseDir: path.join(tmpRoot, "pg"), user: "test", password: "test", port, persistent: false, onLog: () => {} });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("leadlens_test");
  const url = `postgresql://test:test@127.0.0.1:${port}/leadlens_test`;
  execFileSync("pnpm", ["exec", "prisma", "migrate", "deploy"], {
    cwd: repoRoot,
    env: { ...process.env, DIRECT_URL: url, DATABASE_URL: url },
    stdio: "pipe",
  });
  project.provide("databaseUrl", url);
  project.provide("storageDir", path.join(tmpRoot, "storage"));
}

export async function teardown() {
  await pg?.stop();
  if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
}

declare module "vitest" {
  export interface ProvidedContext {
    databaseUrl: string;
    storageDir: string;
  }
}
