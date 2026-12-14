"use server";

import { AcceptResponse, Session } from "@gymrelay/contracts";
import { redirect } from "next/navigation";
import { failure, field, raw, type ActionState } from "../../lib/form";
import { safeNext } from "../../lib/session-rules";
import { api, clearSession, publicCall, storeSession } from "../../lib/server";

export async function loginAction(_: ActionState, data: FormData): Promise<ActionState> {
  const result = await publicCall<Session>("/v1/auth/login", { method: "POST", body: { email: field(data, "email"), password: raw(data, "password") }, schema: Session });
  if (!result.ok) return failure(result);
  await storeSession(result.data);
  redirect(safeNext(field(data, "next")));
}

export async function recoverAction(_: ActionState, data: FormData): Promise<ActionState> {
  const result = await publicCall<unknown>("/v1/auth/recover", { method: "POST", body: { email: field(data, "email") } });
  if (!result.ok && result.status !== 400) return failure(result);
  if (!result.ok) return { error: "Enter a valid email address." };
  // The same answer whether or not the address has an account.
  return { notice: "If that address has an account, a reset link is on its way. It can take a minute to arrive." };
}

export async function resetPasswordAction(accessToken: string, _: ActionState, data: FormData): Promise<ActionState> {
  const password = raw(data, "password");
  if (password !== raw(data, "confirm")) return { error: "The two passwords do not match.", fieldErrors: { confirm: "The two passwords do not match." } };
  const result = await publicCall<unknown>("/v1/auth/reset", { method: "POST", body: { accessToken, newPassword: password } });
  if (!result.ok) return failure(result);
  redirect("/login?reset=1");
}

export async function acceptInviteAction(token: string, _: ActionState, data: FormData): Promise<ActionState> {
  const password = raw(data, "password");
  if (password !== raw(data, "confirm")) return { error: "The two passwords do not match.", fieldErrors: { confirm: "The two passwords do not match." } };
  const result = await publicCall<AcceptResponse>("/v1/invitations/accept", { method: "POST", body: { token, password, displayName: field(data, "displayName") }, schema: AcceptResponse });
  if (!result.ok) {
    if (result.code === "conflict" && result.details?.code === "account_exists") return { error: result.message, next: "sign-in" };
    return failure(result);
  }
  if (result.data.kind === "member") return { notice: "Your account is ready.", next: "done-member" };
  if (result.data.session) {
    await storeSession(result.data.session);
    redirect("/");
  }
  redirect("/login");
}

export async function acceptExistingAction(token: string): Promise<void> {
  const result = await api<AcceptResponse>("/v1/invitations/accept-existing", { method: "POST", body: { token }, schema: AcceptResponse });
  if (!result.ok) redirect(`/invite/${token}?problem=${encodeURIComponent(result.message)}`);
  redirect(result.data.kind === "staff" ? "/" : `/invite/${token}?joined=1`);
}

export async function signOutAction(): Promise<void> {
  // Ask the API to end the session too, so the refresh token stops working everywhere.
  await api<unknown>("/v1/auth/logout", { method: "POST" }).catch(() => undefined);
  await clearSession();
  redirect("/login");
}
