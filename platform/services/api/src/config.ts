import { z } from "zod";

const Base64Key32 = z
  .string()
  .min(1)
  .refine((value) => {
    try {
      return Buffer.from(value, "base64").length === 32;
    } catch {
      return false;
    }
  }, "must be 32 bytes, base64 encoded");

const Schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("127.0.0.1"),
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  DATABASE_URL: z.string().min(1),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),

  // The sign-in service (Supabase Auth). The API is the only thing that talks to it; apps and the dashboard never do.
  SUPABASE_URL: z.url(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  SUPABASE_SECRET_KEY: z.string().min(1),

  // Master key for the rotating attendance QR (docs/specs/rotating-qr.md). Never stored in the database.
  QR_MASTER_KEY: Base64Key32,

  // Where the dashboard lives; used in the links inside emails.
  PUBLIC_APP_URL: z.url(),
  // Outgoing mail. In development this points at the local inbox (Mailpit).
  SMTP_URL: z.string().min(1),
  MAIL_FROM: z.string().min(3).default("GymRelay <no-reply@gymrelay.local>"),
});

export type Config = z.infer<typeof Schema>;

/**
 * Reads and checks the environment once at start-up. A bad value stops the process with the names of the offending
 * keys. The values themselves are never printed: they may contain credentials.
 */
export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))].sort();
    throw new Error(`Invalid configuration, check these environment variables: ${keys.join(", ")}`);
  }
  const config = parsed.data;
  if (config.NODE_ENV === "production" && config.CORS_ORIGINS.includes("*")) {
    throw new Error("Invalid configuration, check these environment variables: CORS_ORIGINS");
  }
  return config;
}

/** The token issuer the sign-in service puts in every access token. */
export const issuerOf = (config: Pick<Config, "SUPABASE_URL">): string => `${config.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1`;
