export const COOKIE_ACCESS = "gr_at";
export const COOKIE_REFRESH = "gr_rt";
/** Which of a person's gyms the dashboard is showing. Not secret; the API re-checks access on every request. */
export const COOKIE_GYM = "gr_gym";

const THIRTY_DAYS = 60 * 60 * 24 * 30;

export interface SessionTokens {
  accessToken: string;
  refreshToken: string;
}

export interface CookieOptions {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: "/";
  maxAge: number;
}

/**
 * Session cookies are HttpOnly (page scripts can never read a token), SameSite=Lax (not sent on cross-site posts), and
 * Secure everywhere except plain-http local development. The access cookie outlives the token inside it so the proxy can
 * see an expired token and refresh it, instead of finding nothing.
 */
export function sessionCookieOptions(env: { NODE_ENV?: string; INSECURE_COOKIES?: string }): CookieOptions {
  return { httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production" && env.INSECURE_COOKIES !== "1", path: "/", maxAge: THIRTY_DAYS };
}

export function cookiePairs(tokens: SessionTokens): [string, string][] {
  return [
    [COOKIE_ACCESS, tokens.accessToken],
    [COOKIE_REFRESH, tokens.refreshToken],
  ];
}
