// Starts a throwaway local PostgreSQL (embedded-postgres) for automated tests and
// for creating migrations. The application itself is meant to run on Neon.
//   node scripts/local-postgres.mjs [port]
// Prints the connection string, then keeps running until Ctrl+C.
import { createRequire } from "node:module";
import path from "node:path";
import fs from "node:fs";

const require = createRequire(path.resolve("apps/api/package.json"));
const { default: EmbeddedPostgres } = await import(require.resolve("embedded-postgres"));

const port = Number(process.argv[2] ?? 54329);
const dir = path.resolve(".test-db", `pg-${port}`);
const fresh = !fs.existsSync(path.join(dir, "PG_VERSION"));
const pg = new EmbeddedPostgres({ databaseDir: dir, user: "leadlens", password: "leadlens", port, persistent: true, onLog: () => {} });
if (fresh) await pg.initialise();
await pg.start();
try { await pg.createDatabase("leadlens"); } catch {}
console.log(`postgresql://leadlens:leadlens@127.0.0.1:${port}/leadlens`);
const stop = async () => { await pg.stop(); process.exit(0); };
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
