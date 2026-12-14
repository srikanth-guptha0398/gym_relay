import { ErrorEnvelope, Session } from "@gymrelay/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import type { GoTrue, GoTrueSession } from "../src/auth/gotrue.js";
import { AppError } from "../src/errors.js";
import { fakeDb, fakeGoTrue, fakeVerifier, recordingMailer, testConfig } from "./helpers.js";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

const session: GoTrueSession = { accessToken: "access.token.value", refreshToken: "refresh-token-value", expiresIn: 3600, expiresAt: 1_800_000_000, userId: "11111111-1111-4111-8111-111111111111", email: "p@example.test" };
const start = async (gotrue: Partial<GoTrue>) => (app = await buildApp({ config: testConfig(), db: fakeDb(), gotrue: fakeGoTrue(gotrue), verifier: fakeVerifier, mailer: recordingMailer().mailer }));
const post = (a: App, url: string, payload: unknown, headers: Record<string, string> = {}) => a.inject({ method: "POST", url, payload: payload as object, headers });

describe("POST /v1/auth/login", () => {
  it("returns only the session, with the email trimmed and lower-cased before it reaches the service", async () => {
    let seen: [string, string] | undefined;
    const a = await start({ passwordLogin: async (e, p) => ((seen = [e, p]), session) });
    const response = await post(a, "/v1/auth/login", { email: "  Person@Example.TEST ", password: "pw" });
    expect(response.statusCode).toBe(200);
    expect(Session.parse(response.json())).toEqual({ accessToken: "access.token.value", refreshToken: "refresh-token-value", expiresIn: 3600, expiresAt: 1_800_000_000 });
    expect(Object.keys(response.json()).sort()).toEqual(["accessToken", "expiresAt", "expiresIn", "refreshToken"]);
    expect(seen).toEqual(["person@example.test", "pw"]);
  });

  it("answers wrong password and unknown account with the same status and message", async () => {
    const a = await start({ passwordLogin: async () => "invalid_credentials" });
    const wrong = await post(a, "/v1/auth/login", { email: "real@example.test", password: "bad" });
    const unknown = await post(a, "/v1/auth/login", { email: "nobody@example.test", password: "bad" });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(ErrorEnvelope.parse(wrong.json()).error.message).toBe(ErrorEnvelope.parse(unknown.json()).error.message);
    expect(ErrorEnvelope.parse(wrong.json()).error.code).toBe("unauthenticated");
  });

  it("rejects a malformed address or a missing password before calling the service", async () => {
    const a = await start({});
    for (const payload of [{ email: "nope", password: "x" }, { email: "a@b.test" }, { email: "a@b.test", password: "" }, {}]) {
      expect((await post(a, "/v1/auth/login", payload)).statusCode).toBe(400);
    }
  });

  it("passes a sign-in outage on as unavailable, not as bad credentials", async () => {
    const a = await start({ passwordLogin: async () => { throw new AppError("unavailable", "Sign-in is temporarily unavailable."); } });
    const response = await post(a, "/v1/auth/login", { email: "a@b.test", password: "x" });
    expect(response.statusCode).toBe(503);
  });

  it("limits repeated attempts for one address, without limiting other addresses", async () => {
    const a = await start({ passwordLogin: async () => "invalid_credentials" });
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await post(a, "/v1/auth/login", { email: "victim@example.test", password: `guess-${i}` })).statusCode);
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
    expect(ErrorEnvelope.parse((await post(a, "/v1/auth/login", { email: "victim@example.test", password: "again" })).json()).error.code).toBe("rate_limited");
    expect((await post(a, "/v1/auth/login", { email: "someone-else@example.test", password: "x" })).statusCode).toBe(401);
  });
});

describe("POST /v1/auth/refresh", () => {
  it("returns a new session", async () => {
    const a = await start({ refresh: async () => session });
    expect((await post(a, "/v1/auth/refresh", { refreshToken: "refresh-token-value" })).statusCode).toBe(200);
  });
  it("answers a dead refresh token with 401", async () => {
    const a = await start({ refresh: async () => "invalid" });
    expect((await post(a, "/v1/auth/refresh", { refreshToken: "refresh-token-value" })).statusCode).toBe(401);
  });
});

describe("POST /v1/auth/logout", () => {
  it("needs a signed-in caller", async () => {
    const a = await start({ logout: async () => { throw new Error("must not be called"); } });
    expect((await post(a, "/v1/auth/logout", undefined)).statusCode).toBe(401);
    expect((await post(a, "/v1/auth/logout", undefined, { authorization: "Bearer not-valid" })).statusCode).toBe(401);
    expect((await post(a, "/v1/auth/logout", undefined, { authorization: "Basic abc" })).statusCode).toBe(401);
  });
  it("hands the caller's own token to the sign-in service", async () => {
    let seen = "";
    const a = await start({ logout: async (t) => void (seen = t) });
    const response = await post(a, "/v1/auth/logout", undefined, { authorization: "Bearer valid.22222222-2222-4222-8222-222222222222" });
    expect(response.statusCode).toBe(204);
    expect(seen).toBe("valid.22222222-2222-4222-8222-222222222222");
  });
});

describe("POST /v1/auth/recover and /v1/auth/reset", () => {
  it("accepts any well-formed address the same way, and sends the link to the dashboard's reset page", async () => {
    let redirect = "";
    const a = await start({ recover: async (_e, r) => void (redirect = r) });
    const known = await post(a, "/v1/auth/recover", { email: "real@example.test" });
    const unknown = await post(a, "/v1/auth/recover", { email: "nobody@example.test" });
    expect([known.statusCode, unknown.statusCode]).toEqual([202, 202]);
    expect(known.json()).toEqual(unknown.json());
    expect(redirect).toBe("http://localhost:3000/reset-password");
  });
  it("limits reset emails per address", async () => {
    const a = await start({ recover: async () => undefined });
    const codes: number[] = [];
    for (let i = 0; i < 7; i++) codes.push((await post(a, "/v1/auth/recover", { email: "spam@example.test" })).statusCode);
    expect(codes).toEqual([202, 202, 202, 202, 202, 429, 429]);
  });
  it("refuses a short password before calling the service", async () => {
    const a = await start({});
    expect((await post(a, "/v1/auth/reset", { accessToken: "x".repeat(20), newPassword: "short" })).statusCode).toBe(400);
  });
  it("maps the outcomes: success, a dead link, a weak password", async () => {
    const body = { accessToken: "recovery-token-value", newPassword: "a-perfectly-long-password" };
    expect((await post(await start({ updatePassword: async () => "ok" }), "/v1/auth/reset", body)).statusCode).toBe(204);
    await app?.close();
    expect((await post(await start({ updatePassword: async () => "invalid_token" }), "/v1/auth/reset", body)).statusCode).toBe(401);
    await app?.close();
    expect((await post(await start({ updatePassword: async () => "weak_password" }), "/v1/auth/reset", body)).statusCode).toBe(400);
  });
});
