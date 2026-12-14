import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { createProxy } from "../src/proxy";

const NOW = 1_800_000_000_000;
const jwt = (exp: number) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;
const request = (path: string, cookies: Record<string, string> = {}) =>
  new NextRequest(`http://localhost:3000${path}`, { headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") } });

function proxyWith(refresh: { status: number; body?: unknown } | "dead") {
  const calls: unknown[] = [];
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    calls.push(JSON.parse(String(init?.body)));
    if (refresh === "dead") throw new TypeError("down");
    return new Response(JSON.stringify(refresh.body ?? {}), { status: refresh.status });
  }) as unknown as typeof fetch;
  return { calls, proxy: createProxy({ apiBaseUrl: "http://api.test", fetchImpl, now: () => NOW }) };
}
const newSession = { accessToken: jwt(NOW / 1000 + 3600), refreshToken: "new-refresh-token", expiresIn: 3600, expiresAt: NOW / 1000 + 3600 };
const location = (r: Response) => r.headers.get("location") ?? "";

describe("the dashboard's request proxy", () => {
  it("lets a signed-in person through untouched", async () => {
    const { proxy, calls } = proxyWith({ status: 500 });
    const response = await proxy(request("/members", { gr_at: jwt(NOW / 1000 + 3600), gr_rt: "r" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(calls).toHaveLength(0);
  });

  it("sends a signed-out visitor to sign in, remembering where they were going", async () => {
    const response = await proxyWith({ status: 500 }).proxy(request("/members?query=asha"));
    expect(response.status).toBe(307);
    expect(location(response)).toBe("http://localhost:3000/login?next=%2Fmembers%3Fquery%3Dasha");
  });

  it("does not add a next marker for the home page", async () => {
    expect(location(await proxyWith({ status: 500 }).proxy(request("/")))).toBe("http://localhost:3000/login");
  });

  it("lets a signed-out visitor open the public pages", async () => {
    for (const path of ["/login", "/forgot-password", "/reset-password", `/invite/${"A".repeat(43)}`]) {
      const response = await proxyWith({ status: 500 }).proxy(request(path));
      expect(response.headers.get("x-middleware-next"), path).toBe("1");
    }
  });

  it("keeps a signed-in person off the sign-in page, and sends them on to where they were going", async () => {
    const cookies = { gr_at: jwt(NOW / 1000 + 3600), gr_rt: "r" };
    expect(location(await proxyWith({ status: 500 }).proxy(request("/login", cookies)))).toBe("http://localhost:3000/");
    expect(location(await proxyWith({ status: 500 }).proxy(request("/login?next=/attendance", cookies)))).toBe("http://localhost:3000/attendance");
    expect(location(await proxyWith({ status: 500 }).proxy(request("/login?next=//evil.example", cookies)))).toBe("http://localhost:3000/");
  });

  it("exchanges an expired token for a new one and hands the new cookies to the page", async () => {
    const { proxy, calls } = proxyWith({ status: 200, body: newSession });
    const response = await proxy(request("/members", { gr_at: jwt(NOW / 1000 - 5), gr_rt: "old-refresh-token" }));
    expect(calls).toEqual([{ refreshToken: "old-refresh-token" }]);
    expect(response.status).toBe(200);
    const setCookie = response.headers.getSetCookie().join("\n");
    expect(setCookie).toContain("gr_at=");
    expect(setCookie).toContain("gr_rt=new-refresh-token");
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=lax/i);
    // The page being rendered must see the new cookies, not the old ones.
    expect(response.headers.get("x-middleware-request-cookie") ?? "").toContain("gr_rt=new-refresh-token");
  });

  it("ends the session when the refresh is refused", async () => {
    const response = await proxyWith({ status: 401, body: { error: { code: "unauthenticated", message: "x", requestId: "r" } } }).proxy(request("/members", { gr_at: jwt(NOW / 1000 - 5), gr_rt: "dead" }));
    expect(response.status).toBe(307);
    expect(location(response)).toContain("/login");
    expect(response.headers.getSetCookie().join("\n")).toMatch(/gr_rt=;|gr_rt=; /);
  });

  it("keeps the session when the service is simply down", async () => {
    const response = await proxyWith("dead").proxy(request("/members", { gr_at: jwt(NOW / 1000 - 5), gr_rt: "r" }));
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});
