import type { Db, Queryable } from "../db.js";
import { audit } from "../audit.js";
import { invitationEmail } from "../mail/invitationEmail.js";
import type { Mailer } from "../mail/mailer.js";
import type { StaffRole } from "../gym/access.js";
import { hashInviteToken, INVITATION_DAYS, newInviteToken } from "./tokens.js";

export interface IssueInput {
  gymId: string;
  kind: "staff" | "member";
  email: string;
  staffRole?: StaffRole | null;
  memberId?: string | null;
}

export interface IssuedInvitation {
  invitationId: string;
  token: string;
  expiresAt: Date;
  email: string;
  kind: "staff" | "member";
  staffRole: StaffRole | null;
  gymName: string;
  primaryColor: string;
}

/**
 * Creates an invitation, or renews the pending one for the same address and purpose with a fresh link (the old link stops
 * working). Runs inside the caller's transaction. Returns the token, which exists only in memory from here: it goes into
 * the email and nowhere else; the database keeps its hash.
 */
export async function issueInvitation(q: Queryable, input: IssueInput): Promise<IssuedInvitation> {
  const token = newInviteToken();
  const hash = hashInviteToken(token);
  const staffRole = input.kind === "staff" ? (input.staffRole ?? null) : null;
  const memberId = input.kind === "member" ? (input.memberId ?? null) : null;
  const days = `${INVITATION_DAYS} days`;

  const existing = await q.query<{ id: string; staff_role: string | null; member_id: string | null }>(
    "select id, staff_role, member_id from core.invitation where gym_id = $1 and kind = $2 and email = $3 and status = 'pending' for update",
    [input.gymId, input.kind, input.email],
  );
  const current = existing.rows[0];
  let invitationId: string;
  let expiresAt: Date;
  if (current && current.staff_role === staffRole && current.member_id === memberId) {
    const renewed = await q.query<{ expires_at: Date }>("update core.invitation set token_hash = $2, expires_at = now() + $3::interval where id = $1 returning expires_at", [current.id, hash, days]);
    invitationId = current.id;
    expiresAt = renewed.rows[0]?.expires_at ?? new Date();
  } else {
    // A pending invitation for a different role or member is replaced, not edited, so what was offered is never changed silently.
    if (current) await q.query("update core.invitation set status = 'revoked' where id = $1", [current.id]);
    const created = await q.query<{ id: string; expires_at: Date }>(
      `insert into core.invitation (gym_id, kind, email, staff_role, member_id, token_hash, expires_at, created_by)
       values ($1, $2, $3, $4, $5, $6, now() + $7::interval, app.actor_id()) returning id, expires_at`,
      [input.gymId, input.kind, input.email, staffRole, memberId, hash, days],
    );
    invitationId = created.rows[0]?.id ?? "";
    expiresAt = created.rows[0]?.expires_at ?? new Date();
  }

  const gym = await q.query<{ name: string; primary_color: string }>(
    "select g.name, coalesce(t.primary_color, '#4FD1C5') as primary_color from core.gym g left join core.gym_theme t on t.gym_id = g.id where g.id = $1",
    [input.gymId],
  );
  await audit(q, input.gymId, "invitation.issued", input.kind, invitationId, { staffRole, renewed: Boolean(current) });
  return {
    invitationId,
    token,
    expiresAt,
    email: input.email,
    kind: input.kind,
    staffRole: staffRole as StaffRole | null,
    gymName: gym.rows[0]?.name ?? "Your gym",
    primaryColor: gym.rows[0]?.primary_color ?? "#4FD1C5",
  };
}

export const inviteLink = (publicAppUrl: string, token: string): string => `${publicAppUrl.replace(/\/+$/, "")}/invite/${token}`;

/**
 * Emails an issued invitation. Called after the transaction that created it has committed, so a mail failure can never
 * undo or hide the invitation: the caller learns it was not sent and can resend. Returns whether the email went out.
 */
export async function sendInvitation(deps: { db: Db; mailer: Mailer; publicAppUrl: string; actorUserId: string; log: { warn: (o: object, m: string) => void } }, issued: IssuedInvitation): Promise<boolean> {
  try {
    await deps.mailer.send(
      invitationEmail({ to: issued.email, gymName: issued.gymName, kind: issued.kind, staffRole: issued.staffRole, link: inviteLink(deps.publicAppUrl, issued.token), expiresAt: issued.expiresAt, primaryColor: issued.primaryColor }),
    );
  } catch (error) {
    deps.log.warn({ err: error instanceof Error ? error.message : "mail error", invitationId: issued.invitationId }, "invitation email was not sent");
    return false;
  }
  await deps.db.withActor({ userId: deps.actorUserId }, (q) => q.query("update core.invitation set last_sent_at = now(), send_count = send_count + 1 where id = $1", [issued.invitationId]));
  return true;
}
