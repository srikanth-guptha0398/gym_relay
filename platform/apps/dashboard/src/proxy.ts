import { Session } from "@gymrelay/contracts";
import { NextResponse, type NextRequest } from "next/server";
import { callApi } from "./lib/api";
import { COOKIE_ACCESS, COOKIE_REFRESH, cookiePairs, sessionCookieOptions } from "./lib/cookies";
import { decideSession, isPublicPath, safeNext } from "./lib/session-rules";

export interface ProxyDeps {
  apiBaseUrl: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

const toLogin = (request: NextRequest): NextResponse => {
  const url = new URL("/login", request.url);
  const next = request.nextUrl.pathname + request.nextUrl.search;
  if (next !== "/") url.searchParams.set("next", safeNext(next));
  const response = NextResponse.redirect(url);
  response.cookies.delete(COOKIE_ACCESS);
  response.cookies.delete(COOKIE_REFRESH);
  return response;
};

/**
 * Runs before every page. It keeps the session alive (a token about to expire is exchanged for a fresh one, and the new
 * cookies are passed on to the page being rendered), sends signed-out visitors to the sign-in page, and never lets a
 * signed-in person sit on it. Server actions skip this, so each one is authorised by the API itself.
 */
export function createProxy(deps: ProxyDeps) {
  const now = deps.now ?? Date.now;
  return async function proxy(request: NextRequest): Promise<NextResponse> {
    const { pathname } = request.nextUrl;
    const access = request.cookies.get(COOKIE_ACCESS)?.value;
    const refresh = request.cookies.get(COOKIE_REFRESH)?.value;
    const decision = decideSession(access, refresh, Math.floor(now() / 1000));
    const publicPath = isPublicPath(pathname);

    if (decision === "anonymous") return publicPath ? NextResponse.next() : toLogin(request);

    if (decision === "refresh") {
      const refreshed = await callApi<Session>("/v1/auth/refresh", { method: "POST", body: { refreshToken: refresh }, schema: Session, baseUrl: deps.apiBaseUrl, ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}) });
      if (!refreshed.ok) {
        // A refused refresh means the session is over. A service outage does not: keep the cookies and let the page say so.
        if (refreshed.status === 0) return NextResponse.next();
        return publicPath ? NextResponse.next() : toLogin(request);
      }
      const pairs = cookiePairs({ accessToken: refreshed.data.accessToken, refreshToken: refreshed.data.refreshToken });
      for (const [name, value] of pairs) request.cookies.set(name, value);
      const headers = new Headers(request.headers);
      headers.set("cookie", request.cookies.toString());
      const response = NextResponse.next({ request: { headers } });
      const options = sessionCookieOptions({ NODE_ENV: process.env.NODE_ENV, ...(process.env.INSECURE_COOKIES ? { INSECURE_COOKIES: process.env.INSECURE_COOKIES } : {}) });
      for (const [name, value] of pairs) response.cookies.set(name, value, options);
      return response;
    }

    if (pathname === "/login") return NextResponse.redirect(new URL(safeNext(request.nextUrl.searchParams.get("next")), request.url));
    return NextResponse.next();
  };
}

export const proxy = createProxy({ apiBaseUrl: process.env.API_BASE_URL ?? "http://127.0.0.1:8787" });

export const config = {
  // Everything except static files and the scanner's decoder.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|zxing_reader.wasm|.*\\.(?:svg|png|ico|webmanifest)$).*)"],
};
