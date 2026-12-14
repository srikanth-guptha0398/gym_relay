import { Me } from "@gymrelay/contracts";
import { describe, expect, it } from "vitest";
import { callApi } from "../src/lib/api";

const json = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const base = "http://api.test/";

describe("calling the API", () => {
  it("sends the bearer token and a JSON body, to a clean URL", async () => {
    let seen: { url: string; init?: RequestInit } | undefined;
    const fetchImpl = (async (url: string, init?: RequestInit) => ((seen = { url, ...(init ? { init } : {}) }), new Response("{}", { status: 200 }))) as unknown as typeof fetch;
    await callApi("/v1/x", { method: "POST", body: { a: 1 }, token: "tok", baseUrl: base, fetchImpl });
    expect(seen?.url).toBe("http://api.test/v1/x");
    expect((seen?.init?.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(seen?.init?.body).toBe('{"a":1}');
  });

  it("returns data that matches the contract", async () => {
    const me = { user: { id: "11111111-1111-4111-8111-111111111111", email: "a@b.test", displayName: null }, staff: [], member: [] };
    const result = await callApi("/v1/me", { schema: Me, baseUrl: base, fetchImpl: json(200, me) });
    expect(result).toMatchObject({ ok: true, data: { user: { email: "a@b.test" } } });
  });

  it("does not trust an answer that breaks the contract", async () => {
    const result = await callApi("/v1/me", { schema: Me, baseUrl: base, fetchImpl: json(200, { nonsense: true }) });
    expect(result).toMatchObject({ ok: false, code: "unavailable" });
  });

  it("reads the error envelope on a refusal", async () => {
    const result = await callApi("/v1/x", { baseUrl: base, fetchImpl: json(409, { error: { code: "conflict", message: "Already there.", requestId: "r1", details: { field: "email" } } }) });
    expect(result).toEqual({ ok: false, status: 409, code: "conflict", message: "Already there.", details: { field: "email" } });
  });

  it("gives a plain message for an error it cannot read", async () => {
    expect(await callApi("/v1/x", { baseUrl: base, fetchImpl: json(500, { weird: 1 }) })).toMatchObject({ ok: false, status: 500, code: "internal" });
  });

  it("turns a dead network, a bad body and a timeout into 'unavailable'", async () => {
    const dead = (async () => { throw new TypeError("fetch failed"); }) as unknown as typeof fetch;
    const html = (async () => new Response("<html>bad gateway</html>", { status: 200 })) as unknown as typeof fetch;
    const hang = ((_u: string, init?: RequestInit) => new Promise((_r, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch;
    for (const fetchImpl of [dead, html]) expect(await callApi("/v1/x", { baseUrl: base, fetchImpl })).toMatchObject({ ok: false, status: 0, code: "unavailable" });
    expect(await callApi("/v1/x", { baseUrl: base, fetchImpl: hang, timeoutMs: 30 })).toMatchObject({ ok: false, status: 0, code: "unavailable" });
  });

  it("accepts an empty successful body", async () => {
    const empty = (async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    expect(await callApi("/v1/x", { method: "POST", baseUrl: base, fetchImpl: empty })).toMatchObject({ ok: true, status: 204 });
  });
});
