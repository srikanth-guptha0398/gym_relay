// Writes the local development settings for the API and the dashboard from the running local Supabase stack, so keys are
// never copied by hand. Local development only: it reads the stack's built-in development keys. Existing values that are not
// derived from the stack (for example the QR master key) are kept, so re-running is safe.
//   Usage: pnpm env:local
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const apiEnvPath = join(root, "services/api/.env");
const dashEnvPath = join(root, "apps/dashboard/.env.local");

let status;
try {
  status = JSON.parse(execFileSync("pnpm", ["exec", "supabase", "status", "-o", "json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
} catch {
  process.stderr.write("The local Supabase stack is not running. Start it first: pnpm db:start\n");
  process.exit(1);
}

const parse = (path) =>
  existsSync(path)
    ? Object.fromEntries(
        readFileSync(path, "utf8")
          .split("\n")
          .filter((line) => line.includes("=") && !line.trim().startsWith("#"))
          .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
      )
    : {};

const previous = parse(apiEnvPath);
const api = {
  NODE_ENV: "development",
  HOST: previous.HOST ?? "127.0.0.1",
  PORT: previous.PORT ?? "8787",
  LOG_LEVEL: previous.LOG_LEVEL ?? "info",
  DATABASE_URL: "postgres://gymrelay_api:gymrelay_dev_only@127.0.0.1:54322/postgres",
  OWNER_DATABASE_URL: status.DB_URL,
  GYMRELAY_API_DB_PASSWORD: "gymrelay_dev_only",
  CORS_ORIGINS: previous.CORS_ORIGINS ?? "http://localhost:3000",
  SUPABASE_URL: status.API_URL,
  SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY,
  QR_MASTER_KEY: previous.QR_MASTER_KEY ?? randomBytes(32).toString("base64"),
  PUBLIC_APP_URL: previous.PUBLIC_APP_URL ?? "http://localhost:3000",
  SMTP_URL: "smtp://127.0.0.1:54325",
  MAIL_FROM: previous.MAIL_FROM ?? "GymRelay <no-reply@gymrelay.local>",
  // Used only by tests that read the local inbox.
  MAILPIT_URL: status.MAILPIT_URL ?? "http://127.0.0.1:54324",
};
writeFileSync(apiEnvPath, Object.entries(api).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
chmodSync(apiEnvPath, 0o600);

const dash = { API_BASE_URL: `http://127.0.0.1:${api.PORT}`, ...parse(dashEnvPath) };
writeFileSync(dashEnvPath, Object.entries(dash).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
process.stdout.write(`Wrote ${apiEnvPath.replace(root + "/", "")} and ${dashEnvPath.replace(root + "/", "")}\n`);
