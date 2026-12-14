import { expiryOf } from "./jwt";

/** Refresh when the access token has less than this many seconds left, so a page never renders with a token about to die. */
export const REFRESH_MARGIN_SECONDS = 90;

export type SessionDecision =
  | "ok" // a usable access token
  | "refresh" // the access token is missing, expired or about to expire, and a refresh token exists
  | "anonymous"; // nothing to go on

/** Pure rule: what to do with the cookies a request arrived with. */
export function decideSession(accessToken: string | undefined, refreshToken: string | undefined, nowSeconds: number): SessionDecision {
  const exp = expiryOf(accessToken);
  if (exp !== null && exp - nowSeconds > REFRESH_MARGIN_SECONDS) return "ok";
  return refreshToken ? "refresh" : "anonymous";
}

/** Paths a signed-out person may open. Everything else needs a session. */
const PUBLIC_EXACT = new Set(["/login", "/forgot-password", "/reset-password"]);
const PUBLIC_PREFIXES = ["/invite/"];

export const isPublicPath = (pathname: string): boolean => PUBLIC_EXACT.has(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));

/** Where to go after signing in. Only same-site paths are allowed, so a crafted link cannot send someone elsewhere. */
export function safeNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\") || next.includes("\n") || next.includes("\r")) return "/";
  return next;
}
