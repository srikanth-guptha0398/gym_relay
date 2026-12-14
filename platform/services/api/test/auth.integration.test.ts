import { randomUUID } from "node:crypto";
import { Me, Session } from "@gymrelay/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createGoTrue, type GoTrue } from "../src/auth/gotrue.js";
import { createTokenVerifier, publishedKeys } from "../src/auth/tokens.js";
import { issuerOf, loadConfig } from "../src/config.js";
import { createDb, type Db } from "../src/db.js";
import { recordingMailer } from "./helpers.js";

// The whole sign-in loop against the real local sign-in service: real accounts, real tokens, real public keys, real email.
const env = process.env;
const enabled = Boolean(env.SUPABASE_URL && env.SUPABASE_SECRET_KEY && env.DATABASE_URL && env.QR_MASTER_KEY);
const mailbox = env.MAILPIT_URL ?? "http://127.0.0.1:54324";

let app: Awaited<ReturnType<typeof buildApp>>;
let db: Db;
let gotrue: GoTrue;
const created: string[] = [];

const newEmail = () => `it-${randomUUID().slice(0, 8)}@example.test`;
async function account(password = "a-long-test-password-1"): Promise<{ email: string; userId: string; password: string }> {
  const email = newEmail();
  const result = await gotrue.adminCreateUser(email, password);
  if (result === "exists") throw new Error("unexpected duplicate");
  created.push(result.userId);
  return { email, userId: result.userId, password };
}
const login = (email: string, password: string) => app.inject({ method: "POST", url: "/v1/auth/login", payload: { email, password } });

async function latestMailTo(email: string): Promise<{ Text: string } | null> {
  for (let attempt = 0; attempt < 20; attempt++) {
    const list = (await (await fetch(`${mailbox}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as { messages?: { ID: string }[] };
    const first = list.messages?.[0];
    if (first) return (await (await fetch(`${mailbox}/api/v1/message/${first.ID}`)).json()) as { Text: string };
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
}

describe.skipIf(!enabled)("sign-in against the real local sign-in service", () => {
  beforeAll(async () => {
    const config = loadConfig({ ...env, NODE_ENV: "test", LOG_LEVEL: "silent" });
    gotrue = createGoTrue({ baseUrl: config.SUPABASE_URL, publishableKey: config.SUPABASE_PUBLISHABLE_KEY, secretKey: config.SUPABASE_SECRET_KEY });
    db = createDb({ connectionString: config.DATABASE_URL, maxConnections: 2 });
    const verifier = createTokenVerifier({ issuer: issuerOf(config), audience: "authenticated", keys: publishedKeys(config.SUPABASE_URL) });
    app = await buildApp({ config, db, gotrue, verifier, mailer: recordingMailer().mailer });
  });
  afterAll(async () => {
    for (const id of created) await gotrue?.adminDeleteUser(id).catch(() => undefined);
    await app?.close();
    await db?.close();
  });

  it("refuses public registration: accounts only come from invitations", async () => {
    const config = loadConfig({ ...env, NODE_ENV: "test" });
    const response = await fetch(`${config.SUPABASE_URL}/auth/v1/signup`, { method: "POST", headers: { apikey: config.SUPABASE_PUBLISHABLE_KEY, "content-type": "application/json" }, body: JSON.stringify({ email: newEmail(), password: "a-long-test-password-1" }) });
    expect(response.status).toBe(422);
  });

  it("logs in, and the real token verifies against the published public keys", async () => {
    const { email, userId, password } = await account();
    const response = await login(email, password);
    expect(response.statusCode).toBe(200);
    const session = Session.parse(response.json());
    const profile = await app.inject({ method: "GET", url: "/v1/me", headers: { authorization: `Bearer ${session.accessToken}` } });
    expect(profile.statusCode).toBe(200);
    expect(Me.parse(profile.json()).user).toMatchObject({ id: userId, email });
  });

  it("answers a wrong password and an unknown account identically", async () => {
    const { email } = await account();
    const wrong = await login(email, "definitely-not-the-password");
    const unknown = await login(newEmail(), "definitely-not-the-password");
    expect([wrong.statusCode, unknown.statusCode]).toEqual([401, 401]);
    expect(wrong.json()).toMatchObject({ error: { message: (unknown.json() as { error: { message: string } }).error.message } });
  });

  it("refreshes a session, and logging out ends the refresh token", async () => {
    const { email, password } = await account();
    const first = Session.parse((await login(email, password)).json());
    const refreshed = await app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: first.refreshToken } });
    expect(refreshed.statusCode).toBe(200);
    const second = Session.parse(refreshed.json());
    expect(second.refreshToken).not.toBe(first.refreshToken);

    const out = await app.inject({ method: "POST", url: "/v1/auth/logout", headers: { authorization: `Bearer ${second.accessToken}` } });
    expect(out.statusCode).toBe(204);
    const after = await app.inject({ method: "POST", url: "/v1/auth/refresh", payload: { refreshToken: second.refreshToken } });
    expect(after.statusCode).toBe(401);
  });

  it("resets a password from the emailed link, and only for an address that has an account", async () => {
    const { email, password } = await account();
    const stranger = newEmail();
    expect((await app.inject({ method: "POST", url: "/v1/auth/recover", payload: { email } })).statusCode).toBe(202);
    expect((await app.inject({ method: "POST", url: "/v1/auth/recover", payload: { email: stranger } })).statusCode).toBe(202);

    const mail = await latestMailTo(email);
    expect(mail, "a reset email should arrive in the local inbox").not.toBeNull();
    expect(await latestMailTo(stranger), "no email for an unknown address").toBeNull();

    const link = /https?:\/\/[^\s"<>]+\/auth\/v1\/verify[^\s"<>]*/.exec(mail?.Text ?? "")?.[0];
    expect(link).toBeTruthy();
    const hop = await fetch((link as string).replace(/&amp;/g, "&"), { redirect: "manual" });
    const location = hop.headers.get("location") ?? "";
    expect(location.startsWith("http://localhost:3000/reset-password")).toBe(true);
    const recoveryToken = new URLSearchParams(location.split("#")[1] ?? "").get("access_token");
    expect(recoveryToken).toBeTruthy();

    const reset = await app.inject({ method: "POST", url: "/v1/auth/reset", payload: { accessToken: recoveryToken, newPassword: "a-brand-new-password-2" } });
    expect(reset.statusCode).toBe(204);
    expect((await login(email, password)).statusCode).toBe(401);
    expect((await login(email, "a-brand-new-password-2")).statusCode).toBe(200);
  });

  it("rejects a reset with a token that is not a recovery link", async () => {
    const response = await app.inject({ method: "POST", url: "/v1/auth/reset", payload: { accessToken: "x".repeat(40), newPassword: "a-brand-new-password-2" } });
    expect(response.statusCode).toBe(401);
  });
});
