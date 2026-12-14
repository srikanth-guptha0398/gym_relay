"use server";

import { MemberList, ScanResult } from "@gymrelay/contracts";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { api, requireStaff } from "../../../lib/server";

export type ScanOutcome = { ok: true; result: ScanResult } | { ok: false; message: string };

/** Sends one scanned code to the API. The code is used for this request only: it is never stored or logged here. */
export async function scanAction(payload: string, eventId: string): Promise<ScanOutcome> {
  const s = await requireStaff();
  const result = await api<ScanResult>(`/v1/gyms/${s.gym.gymId}/attendance/scan`, { method: "POST", body: { payload, eventId }, schema: ScanResult });
  return result.ok ? { ok: true, result: result.data } : { ok: false, message: result.status === 429 ? "Scanning too fast. Wait a moment." : result.message };
}

export interface FoundMember {
  id: string;
  fullName: string;
  memberNumber: string | null;
  status: string;
}

export async function searchMembersAction(query: string): Promise<FoundMember[]> {
  const s = await requireStaff();
  if (query.trim().length < 2) return [];
  const result = await api<MemberList>(`/v1/gyms/${s.gym.gymId}/members?limit=8&query=${encodeURIComponent(query.trim())}`, { schema: MemberList });
  return result.ok ? result.data.items.map((m) => ({ id: m.id, fullName: m.fullName, memberNumber: m.memberNumber, status: m.status })) : [];
}

export async function manualCheckInAction(memberId: string): Promise<ScanOutcome> {
  const s = await requireStaff();
  const result = await api<ScanResult>(`/v1/gyms/${s.gym.gymId}/attendance/manual`, { method: "POST", body: { memberId, eventId: randomUUID() }, schema: ScanResult });
  return result.ok ? { ok: true, result: result.data } : { ok: false, message: result.message };
}

export async function voidVisitAction(attendanceId: string, data: FormData): Promise<void> {
  const s = await requireStaff();
  const reason = String(data.get("reason") ?? "").trim();
  if (reason.length === 0) redirect(`/attendance?problem=${encodeURIComponent("Give a reason for cancelling the visit.")}`);
  const result = await api<unknown>(`/v1/gyms/${s.gym.gymId}/attendance/${attendanceId}/void`, { method: "POST", body: { reason } });
  redirect(result.ok ? `/attendance?notice=${encodeURIComponent("Visit cancelled.")}` : `/attendance?problem=${encodeURIComponent(result.message)}`);
}
