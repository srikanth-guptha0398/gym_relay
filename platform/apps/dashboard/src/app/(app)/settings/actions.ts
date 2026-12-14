"use server";

import { Gym, InvitationSummary, StaffMember } from "@gymrelay/contracts";
import { redirect } from "next/navigation";
import { z } from "zod";
import { failure, field, type ActionState } from "../../../lib/form";
import { api, requireStaff } from "../../../lib/server";

const back = (kind: "notice" | "problem", text: string, anchor = ""): never => redirect(`/settings?${kind}=${encodeURIComponent(text)}${anchor}`);

export async function updateGymAction(_: ActionState, data: FormData): Promise<ActionState> {
  const s = await requireStaff();
  const result = await api<Gym>(`/v1/gyms/${s.gym.gymId}`, { method: "PATCH", body: { name: field(data, "name"), timezone: field(data, "timezone") }, schema: Gym });
  return result.ok ? { notice: "Saved." } : failure(result);
}

export async function updateThemeAction(_: ActionState, data: FormData): Promise<ActionState> {
  const s = await requireStaff();
  const result = await api<Gym>(`/v1/gyms/${s.gym.gymId}/theme`, { method: "PUT", body: { primaryColor: field(data, "primaryColor") }, schema: Gym });
  return result.ok ? { notice: "Colour saved. Members see it the next time they open the app." } : failure(result);
}

export async function inviteStaffAction(_: ActionState, data: FormData): Promise<ActionState> {
  const s = await requireStaff();
  const result = await api<{ emailSent: boolean; invitation: InvitationSummary }>(`/v1/gyms/${s.gym.gymId}/staff/invitations`, {
    method: "POST",
    body: { email: field(data, "email"), role: field(data, "role") },
    schema: z.object({ emailSent: z.boolean(), invitation: InvitationSummary }),
  });
  if (!result.ok) return failure(result);
  return { notice: result.data.emailSent ? `Invitation sent to ${result.data.invitation.email}.` : `The invitation for ${result.data.invitation.email} was created, but the email could not be sent. Use “Send again” below.` };
}

export async function updateStaffAction(staffId: string, data: FormData): Promise<void> {
  const s = await requireStaff();
  const body = data.get("remove") ? { status: "removed" } : { role: field(data, "role") };
  const result = await api<StaffMember>(`/v1/gyms/${s.gym.gymId}/staff/${staffId}`, { method: "PATCH", body, schema: StaffMember });
  return result.ok ? back("notice", data.get("remove") ? "Removed from the team." : "Role changed.", "#team") : back("problem", result.message, "#team");
}

export async function resendInvitationAction(invitationId: string): Promise<void> {
  const s = await requireStaff();
  const result = await api<{ emailSent: boolean }>(`/v1/gyms/${s.gym.gymId}/invitations/${invitationId}/resend`, { method: "POST", schema: z.object({ emailSent: z.boolean() }).loose() });
  if (!result.ok) return back("problem", result.message, "#invitations");
  back("notice", result.data.emailSent ? "Invitation sent again." : "A new link was made, but the email could not be sent. Try again in a moment.", "#invitations");
}

export async function revokeInvitationAction(invitationId: string): Promise<void> {
  const s = await requireStaff();
  const result = await api<unknown>(`/v1/gyms/${s.gym.gymId}/invitations/${invitationId}/revoke`, { method: "POST" });
  return result.ok ? back("notice", "Invitation cancelled.", "#invitations") : back("problem", result.message, "#invitations");
}
