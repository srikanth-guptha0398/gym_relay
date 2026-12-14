import type { Config } from "../src/config.js";
import type { Db } from "../src/db.js";
import type { Mail, Mailer } from "../src/mail/mailer.js";
import type { GoTrue } from "../src/auth/gotrue.js";
import type { TokenVerifier } from "../src/auth/tokens.js";

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    NODE_ENV: "test",
    HOST: "127.0.0.1",
    PORT: 0,
    LOG_LEVEL: "silent",
    DATABASE_URL: "postgres://unused",
    CORS_ORIGINS: ["http://localhost:3000"],
    SUPABASE_URL: "http://127.0.0.1:54321",
    SUPABASE_PUBLISHABLE_KEY: "test-publishable",
    SUPABASE_SECRET_KEY: "test-secret",
    QR_MASTER_KEY: Buffer.alloc(32, 7).toString("base64"),
    PUBLIC_APP_URL: "http://localhost:3000",
    SMTP_URL: "smtp://127.0.0.1:1",
    MAIL_FROM: "GymRelay <no-reply@gymrelay.local>",
    ...overrides,
  };
}

/** A database stand-in for tests that must not touch Postgres. Any attempt to run work through it fails loudly. */
export function fakeDb(pingResult = true): Db {
  const refuse = async () => {
    throw new Error("fakeDb: this test must not reach the database");
  };
  return { ping: async () => pingResult, withActor: refuse, withoutActor: refuse, close: async () => undefined };
}

/** A sign-in service stand-in that refuses everything; tests replace the methods they need. */
export function fakeGoTrue(overrides: Partial<GoTrue> = {}): GoTrue {
  const refuse = async (): Promise<never> => {
    throw new Error("fakeGoTrue: this test must not reach the sign-in service");
  };
  return {
    passwordLogin: refuse,
    refresh: refuse,
    logout: refuse,
    recover: refuse,
    updatePassword: refuse,
    adminCreateUser: refuse,
    adminDeleteUser: refuse,
    ...overrides,
  };
}

/** Accepts tokens of the form "valid.<uuid>" or "valid.<uuid>.<base64url email>" and nothing else. */
export const fakeVerifier: TokenVerifier = {
  async verify(token) {
    const [kind, userId, encodedEmail] = token.split(".");
    if (kind !== "valid" || !userId) return null;
    return { userId, email: encodedEmail ? Buffer.from(encodedEmail, "base64url").toString("utf8") : "someone@example.test" };
  },
};

/** The bearer token the fake verifier accepts for a user, optionally with a verified email address. */
export const fakeToken = (userId: string, email?: string): string => `valid.${userId}${email ? `.${Buffer.from(email).toString("base64url")}` : ""}`;

/** Records every email instead of sending it; set `failing` to make sending fail. */
export function recordingMailer(): { mailer: Mailer; sent: Mail[]; failing: { value: boolean } } {
  const sent: Mail[] = [];
  const failing = { value: false };
  return {
    sent,
    failing,
    mailer: {
      async send(mail) {
        if (failing.value) throw new Error("smtp down");
        sent.push(mail);
      },
    },
  };
}
