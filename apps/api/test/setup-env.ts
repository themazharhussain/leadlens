import { inject } from "vitest";

// Runs in each test worker before any app module is imported.
process.env.NODE_ENV = "test";
process.env.DATABASE_URL = inject("databaseUrl");
process.env.STORAGE_DIR = inject("storageDir");
process.env.LEADLENS_DISABLE_WORKER = "1";
process.env.LEADLENS_ALLOW_PRIVATE_TARGETS = "1";
process.env.ANTHROPIC_API_KEY = "";
process.env.HUNTER_API_KEY = "";
process.env.GOOGLE_PLACES_API_KEY = "";
process.env.GOOGLE_PLACES_MONTHLY_LIMIT = "";
process.env.ANTHROPIC_MODEL = "";
// Never touch a real bucket from tests: storage specs swap in a fake ObjectStore.
process.env.S3_BUCKET = "";
process.env.XDG_CONFIG_HOME = "/nonexistent-leadlens-test";
