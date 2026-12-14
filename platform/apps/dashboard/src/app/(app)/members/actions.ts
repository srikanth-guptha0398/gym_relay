"use server";

import { ImportPreview, ImportResult, Member, ScanResult } from "@gymrelay/contracts";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { z } from "zod";
import { failure, field, type ActionState } from "../../../lib/form";
import { api, requireStaff } from "../../../lib/server";

const here = (memberId: string, extra: string): never => redirect(`/members/${memberId}?${extra}`);

const bodyFrom = (data: FormData, withStatus: boolean) => ({
  fullName: field(data, "fullName"),
  email: field(data, "email"),
  phone: field(data, "phone"),
  memberNumber: field(data, "memberNumber"),
  startDate: field(data, "startDate"),
  endDate: field(data, "endDate"),
  ...(withStatus && field(data, "status") ? { status: field(data, "status") } : {}),
});

export async function createMemberAction(_: ActionState, data: FormData): Promise<ActionState> {
  const s = await requireStaff();
  const result = await api<Member>(`/v1/gyms/${s.gym.gymId}/members`, { method: "POST", body: bodyFrom(data, false), schema: Member });
  if (!result.ok) return failure(result);
  return here(result.data.id, `notice=${encodeURIComponent("Member added.")}`);
}

export async function updateMemberAction(memberId: string, _: ActionState, data: FormData): Promise<ActionState> {
  const s = await requireStaff();
  const result = await api<Member>(`/v1/gyms/${s.gym.gymId}/members/${memberId}`, { method: "PATCH", body: bodyFrom(data, true), schema: Member });
  if (!result.ok) return failure(result);
  return { notice: "Saved." };
}

export async function inviteMemberAction(memberId: string): Promise<void> {
  const s = await requireStaff();
  const result = await api<{ emailSent: boolean }>(`/v1/gyms/${s.gym.gymId}/members/${memberId}/invitation`, { method: "POST", schema: z.object({ emailSent: z.boolean() }).loose() });
  if (!result.ok) return here(memberId, `problem=${encodeURIComponent(result.message)}`);
  here(memberId, `notice=${encodeURIComponent(result.data.emailSent ? "Invitation sent." : "The invitation was created, but the email could not be sent. Try again in a moment.")}`);
}

export async function rotateKeyAction(memberId: string): Promise<void> {
  const s = await requireStaff();
  const result = await api<{ keyVersion: number }>(`/v1/gyms/${s.gym.gymId}/members/${memberId}/qr/rotate`, { method: "POST", schema: z.object({ keyVersion: z.number() }) });
  if (!result.ok) return here(memberId, `problem=${encodeURIComponent(result.message)}`);
  here(memberId, `notice=${encodeURIComponent("Entry code reset. Their old code no longer works; the app fetches a new one on its own.")}`);
}

export async function checkInAction(memberId: string): Promise<void> {
  const s = await requireStaff();
  const result = await api<ScanResult>(`/v1/gyms/${s.gym.gymId}/attendance/manual`, { method: "POST", body: { memberId, eventId: randomUUID() }, schema: ScanResult });
  if (!result.ok) return here(memberId, `problem=${encodeURIComponent(result.message)}`);
  const text = result.data.outcome === "credited" ? "Checked in for today." : result.data.outcome === "already_credited" ? "Already checked in today." : "Could not check in: the membership is not active.";
  here(memberId, `notice=${encodeURIComponent(text)}`);
}

export type PreviewResult = { ok: true; preview: ImportPreview } | { ok: false; message: string };
export type ImportOutcome = { ok: true; result: ImportResult } | { ok: false; message: string };

export async function previewImportAction(csv: string): Promise<PreviewResult> {
  const s = await requireStaff();
  const result = await api<ImportPreview>(`/v1/gyms/${s.gym.gymId}/members/import/preview`, { method: "POST", body: { csv }, schema: ImportPreview });
  return result.ok ? { ok: true, preview: result.data } : { ok: false, message: result.message };
}

export async function runImportAction(csv: string, sendInvitations: boolean): Promise<ImportOutcome> {
  const s = await requireStaff();
  const result = await api<ImportResult>(`/v1/gyms/${s.gym.gymId}/members/import`, { method: "POST", body: { csv, sendInvitations }, schema: ImportResult });
  return result.ok ? { ok: true, result: result.data } : { ok: false, message: result.message };
}
