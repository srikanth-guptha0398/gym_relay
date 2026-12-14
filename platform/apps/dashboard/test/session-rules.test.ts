import { describe, expect, it } from "vitest";
import { sessionCookieOptions } from "../src/lib/cookies";
import { expiryOf } from "../src/lib/jwt";
import { decideSession, isPublicPath, REFRESH_MARGIN_SECONDS, safeNext } from "../src/lib/session-rules";

const jwt = (exp: unknown) => `h.${Buffer.from(JSON.stringify({ exp })).toString("base64url")}.s`;
const NOW = 1_800_000_000;

describe("reading a token's expiry", () => {
  it("reads exp, and returns null for anything unreadable", () => {
    expect(expiryOf(jwt(NOW + 100))).toBe(NOW + 100);
    for (const bad of [undefined, null, "", "x", "a.b", "a.!!!.c", jwt("soon"), jwt(null), `a.${Buffer.from("not json").toString("base64url")}.c`]) expect(expiryOf(bad as string), String(bad)).toBeNull();
  });
});

describe("what to do with a request's cookies", () => {
  const fresh = jwt(NOW + 3600);
  it("keeps a token with plenty of time left", () => expect(decideSession(fresh, "r", NOW)).toBe("ok"));
  it("refreshes a token that is expired, nearly expired, missing or unreadable, if there is a refresh token", () => {
    for (const access of [jwt(NOW - 10), jwt(NOW + REFRESH_MARGIN_SECONDS), jwt(NOW + 5), undefined, "garbage"]) expect(decideSession(access, "r", NOW), String(access)).toBe("refresh");
  });
  it("treats a token just beyond the margin as usable", () => expect(decideSession(jwt(NOW + REFRESH_MARGIN_SECONDS + 1), "r", NOW)).toBe("ok"));
  it("is anonymous with no usable token and no refresh token", () => {
    expect(decideSession(undefined, undefined, NOW)).toBe("anonymous");
    expect(decideSession(jwt(NOW - 1), undefined, NOW)).toBe("anonymous");
  });
  it("does not let an expired token alone count as signed in", () => expect(decideSession(jwt(NOW - 1), undefined, NOW)).not.toBe("ok"));
});

describe("public pages", () => {
  it("are only sign-in, password reset and invitation links", () => {
    for (const p of ["/login", "/forgot-password", "/reset-password", "/invite/abc", "/invite/" + "A".repeat(43)]) expect(isPublicPath(p), p).toBe(true);
    for (const p of ["/", "/members", "/settings", "/attendance", "/invite", "/login/x", "/loginx", "/api/anything"]) expect(isPublicPath(p), p).toBe(false);
  });
});

describe("where to go after signing in", () => {
  it("allows same-site paths only", () => {
    expect(safeNext("/members?x=1")).toBe("/members?x=1");
    expect(safeNext("/invite/abc")).toBe("/invite/abc");
    for (const bad of [null, undefined, "", "members", "https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "/ok\nSet-Cookie: x=1", "/ok\r\nx"]) expect(safeNext(bad), String(bad)).toBe("/");
  });
});

describe("session cookies", () => {
  it("are HttpOnly, SameSite=Lax and site-wide", () => expect(sessionCookieOptions({ NODE_ENV: "development" })).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" }));
  it("are Secure in production, and only plain-http local runs may switch that off", () => {
    expect(sessionCookieOptions({ NODE_ENV: "production" }).secure).toBe(true);
    expect(sessionCookieOptions({ NODE_ENV: "production", INSECURE_COOKIES: "1" }).secure).toBe(false);
    expect(sessionCookieOptions({ NODE_ENV: "development" }).secure).toBe(false);
  });
});
