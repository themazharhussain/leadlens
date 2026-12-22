import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    root: "./",
    include: ["src/**/*.spec.ts", "test/**/*.spec.ts"],
    globalSetup: ["./test/global-setup.ts"],
    setupFiles: ["./test/setup-env.ts"],
    // One database and one browser: run files sequentially to stay light on resources.
    fileParallelism: false,
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
