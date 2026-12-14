import "server-only";
import { checkBrandColor, Me, type MemberContext, type StaffContext } from "@gymrelay/contracts";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { ZodType } from "zod";
import { callApi, type ApiResult } from "./api";
import { COOKIE_ACCESS, COOKIE_GYM, COOKIE_REFRESH, cookiePairs, sessionCookieOptions, type SessionTokens } from "./cookies";

export const apiBaseUrl = (): string => process.env.API_BASE_URL ?? "http://127.0.0.1:8787";

const cookieEnv = () => ({ NODE_ENV: process.env.NODE_ENV, ...(process.env.INSECURE_COOKIES ? { INSECURE_COOKIES: process.env.INSECURE_COOKIES } : {}) });

/** Stores a new session in HttpOnly cookies. Only callable from a server action or route handler. */
export async function storeSession(tokens: SessionTokens): Promise<void> {
  const store = await cookies();
  for (const [name, value] of cookiePairs(tokens)) store.set(name, value, sessionCookieOptions(cookieEnv()));
}

export async function clearSession(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_ACCESS);
  store.delete(COOKIE_REFRESH);
  store.delete(COOKIE_GYM);
}

/** An API call that is not signed in (sign-in, invitations, password reset). */
export function publicCall<T>(path: string, options: { method?: "GET" | "POST"; body?: unknown; schema?: ZodType<T> } = {}): Promise<ApiResult<T>> {
  return callApi<T>(path, { ...options, baseUrl: apiBaseUrl() });
}

/** An API call as the signed-in person. A refused token sends them to sign in again. */
export async function api<T>(path: string, options: { method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE"; body?: unknown; schema?: ZodType<T> } = {}): Promise<ApiResult<T>> {
  const token = (await cookies()).get(COOKIE_ACCESS)?.value;
  if (!token) redirect("/login");
  const result = await callApi<T>(path, { ...options, token, baseUrl: apiBaseUrl() });
  if (!result.ok && result.status === 401) redirect("/login?expired=1");
  return result;
}

/** Like `api`, but for a page that cannot do anything without the answer: any failure becomes an error page. */
export async function apiOrThrow<T>(path: string, schema: ZodType<T>): Promise<T> {
  const result = await api<T>(path, { schema });
  if (!result.ok) throw new Error(result.status === 404 || result.status === 403 ? "not_found_or_forbidden" : result.message);
  return result.data;
}

export const getMe = cache(async () => api("/v1/me", { schema: Me }));

/** Who is signed in, or null for a visitor; unlike `getMe` it never redirects, so public pages can use it. */
export const maybeMe = cache(async () => {
  const token = (await cookies()).get(COOKIE_ACCESS)?.value;
  if (!token) return null;
  const result = await callApi<Me>("/v1/me", { token, schema: Me, baseUrl: apiBaseUrl() });
  return result.ok ? result.data : null;
});

export interface StaffSession {
  user: { id: string; email: string | null; displayName: string | null };
  gym: StaffContext;
  gyms: StaffContext[];
  /** The brand colour, and the label colour that stays readable on it. */
  accent: { color: string; ink: string };
  memberContexts: MemberContext[];
}

/**
 * The signed-in staff member and the gym the dashboard is showing. Anyone with no staff role anywhere is sent to a page
 * that says so; this dashboard is for staff, and members use the app.
 */
export const requireStaff = cache(async (): Promise<StaffSession> => {
  const me = await getMe();
  if (!me.ok) throw new Error(me.message);
  const gyms = me.data.staff;
  if (gyms.length === 0) redirect("/no-access");
  const chosen = (await cookies()).get(COOKIE_GYM)?.value;
  const gym = gyms.find((g) => g.gymId === chosen) ?? (gyms[0] as StaffContext);
  const check = checkBrandColor(gym.primaryColor);
  return { user: me.data.user, gym, gyms, accent: { color: gym.primaryColor, ink: check?.labelColor ?? "#0B0F14" }, memberContexts: me.data.member };
});

/** What each role may do, in one place, so pages show only what the API would allow. */
export const can = {
  manageGym: (role: StaffContext["role"]) => role === "owner" || role === "admin",
  frontDesk: (role: StaffContext["role"]) => role === "owner" || role === "admin" || role === "reception",
  voidVisits: (role: StaffContext["role"]) => role === "owner" || role === "admin",
};
