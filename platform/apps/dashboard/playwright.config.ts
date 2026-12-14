import { defineConfig, devices } from "@playwright/test";

// Runs the real thing: the real API against the real local database and sign-in service, and the built dashboard.
// Needs the local Supabase stack (pnpm db:start) and a build (pnpm build). Run with: pnpm --filter @gymrelay/dashboard e2e
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: "http://localhost:3000", trace: "retain-on-failure", screenshot: "only-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node --env-file=../../services/api/.env ../../services/api/dist/server.js",
      url: "http://127.0.0.1:8787/v1/health/ready",
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      // The dashboard is run in production mode here, over plain http on this machine, so its cookies are not marked Secure.
      command: "pnpm exec next start --port 3000",
      url: "http://localhost:3000/login",
      reuseExistingServer: true,
      timeout: 60_000,
      env: { INSECURE_COOKIES: "1", API_BASE_URL: "http://127.0.0.1:8787" },
    },
  ],
});
