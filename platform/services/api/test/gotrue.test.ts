import { describe, expect, it } from "vitest";
import { createGoTrue } from "../src/auth/gotrue.js";
import { AppError } from "../src/errors.js";

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

function client(respond: (call: Call) => { status: number; body?: unknown } | Error) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const call: Call = { url: String(url), method: init?.method ?? "GET", headers: init?.headers as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const result = respond(call);
    if (result instanceof Error) throw result;
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), { status: result.status });
  }) as typeof fetch;
  return { calls, gotrue: createGoTrue({ baseUrl: "http://auth.test/", publishableKey: "PUB", secretKey: "SEC", fetchImpl, timeoutMs: 200 }) };
}

const goodSession = { access_token: "a.b.c", refresh_token: "refresh-token-1", expires_in: 3600, expires_at: 1_800_000_000, user: { id: "11111111-1111-4111-8111-111111111111", email: "p@example.test" } };

describe("sign-in service client", () => {
  it("logs in with the publishable key and maps the session", async () => {
    const { gotrue, calls } = client(() => ({ status: 200, body: goodSession }));
    expect(await gotrue.passwordLogin("p@example.test", "pw")).toEqual({ accessToken: "a.b.c", refreshToken: "refresh-token-1", expiresIn: 3600, expiresAt: 1_800_000_000, userId: "11111111-1111-4111-8111-111111111111", email: "p@example.test" });
    expect(calls[0]).toMatchObject({ url: "http://auth.test/auth/v1/token?grant_type=password", method: "POST", body: { email: "p@example.test", password: "pw" } });
    expect(calls[0]?.headers.apikey).toBe("PUB");
  });

  it("treats rejected credentials as an outcome, not an error", async () => {
    for (const status of [400, 401, 422]) {
      expect(await client(() => ({ status, body: { error_code: "invalid_credentials" } })).gotrue.passwordLogin("a@b.test", "x")).toBe("invalid_credentials");
    }
  });

  it("reports an outage as unavailable, never as bad credentials", async () => {
    for (const respond of [() => ({ status: 500 }), () => ({ status: 503 }), () => new Error("connection refused"), () => ({ status: 200, body: { nonsense: true } })]) {
      await expect(client(respond).gotrue.passwordLogin("a@b.test", "x")).rejects.toMatchObject({ code: "unavailable" });
    }
  });

  it("gives up on a service that does not answer", async () => {
    const slow = createGoTrue({ baseUrl: "http://auth.test", publishableKey: "P", secretKey: "S", timeoutMs: 50, fetchImpl: ((_u: unknown, init?: RequestInit) => new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch });
    await expect(slow.passwordLogin("a@b.test", "x")).rejects.toBeInstanceOf(AppError);
  });

  it("refreshes, and maps a dead refresh token to an outcome", async () => {
    expect(await client(() => ({ status: 200, body: goodSession })).gotrue.refresh("r")).toMatchObject({ accessToken: "a.b.c" });
    expect(await client(() => ({ status: 400, body: { error_code: "refresh_token_not_found" } })).gotrue.refresh("r")).toBe("invalid");
  });

  it("logs out with the user's own token and tolerates an already-invalid one", async () => {
    const { gotrue, calls } = client(() => ({ status: 401 }));
    await expect(gotrue.logout("user-token")).resolves.toBeUndefined();
    expect(calls[0]?.url).toBe("http://auth.test/auth/v1/logout?scope=local");
    expect(calls[0]?.headers.authorization).toBe("Bearer user-token");
    await expect(client(() => ({ status: 500 })).gotrue.logout("t")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("asks for a reset email with an encoded redirect, and treats every non-outage answer alike", async () => {
    const { gotrue, calls } = client(() => ({ status: 200 }));
    await gotrue.recover("p@example.test", "http://localhost:3000/reset-password");
    expect(calls[0]?.url).toBe("http://auth.test/auth/v1/recover?redirect_to=http%3A%2F%2Flocalhost%3A3000%2Freset-password");
    for (const status of [200, 400, 404, 422, 429]) await expect(client(() => ({ status })).gotrue.recover("x@y.test", "http://x")).resolves.toBeUndefined();
    await expect(client(() => ({ status: 502 })).gotrue.recover("x@y.test", "http://x")).rejects.toMatchObject({ code: "unavailable" });
  });

  it("updates a password with the recovery token and maps the outcomes", async () => {
    expect(await client(() => ({ status: 200 })).gotrue.updatePassword("t", "a-long-password")).toBe("ok");
    expect(await client(() => ({ status: 401 })).gotrue.updatePassword("t", "a-long-password")).toBe("invalid_token");
    expect(await client(() => ({ status: 422, body: { error_code: "weak_password" } })).gotrue.updatePassword("t", "x")).toBe("weak_password");
  });

  it("creates accounts with the secret key and a pre-confirmed address, and reports an existing address", async () => {
    const { gotrue, calls } = client(() => ({ status: 200, body: { id: "22222222-2222-4222-8222-222222222222" } }));
    expect(await gotrue.adminCreateUser("n@example.test", "a-long-password")).toEqual({ userId: "22222222-2222-4222-8222-222222222222" });
    expect(calls[0]?.headers.apikey).toBe("SEC");
    expect(calls[0]?.body).toEqual({ email: "n@example.test", password: "a-long-password", email_confirm: true });
    expect(await client(() => ({ status: 422, body: { error_code: "email_exists" } })).gotrue.adminCreateUser("n@example.test", "a-long-password")).toBe("exists");
    await expect(client(() => ({ status: 500 })).gotrue.adminCreateUser("n@example.test", "x")).rejects.toMatchObject({ code: "unavailable" });
  });
});
