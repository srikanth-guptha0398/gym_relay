import { defineConfig } from "vitest/config";

// Local database settings live in .env (git-ignored). Load it here so database tests find them; if the file is absent
// those tests are reported as skipped rather than silently passing.
try {
  process.loadEnvFile(".env");
} catch {
  // no .env file
}

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // Database tests share one local Postgres; run files one after another so schemas built by one cannot clash.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
