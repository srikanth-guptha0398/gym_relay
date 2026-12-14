import type pg from "pg";
import { inviteLink } from "../invitations/service.js";
import { hashInviteToken, INVITATION_DAYS, newInviteToken } from "../invitations/tokens.js";
import { invitationEmail } from "../mail/invitationEmail.js";
import type { Mailer } from "../mail/mailer.js";

export interface CreateGymInput {
  name: string;
  ownerEmail: string;
  timezone?: string;
  publicAppUrl: string;
}

export interface CreatedGym {
  gymId: string;
  inviteLink: string;
  expiresAt: Date;
  emailSent: boolean;
}

/**
 * Platform-operator action: creates a gym and an invitation for its first owner. It uses the database owner connection and
 * is run from the command line, never exposed through the API, because gyms are created by the platform operator, not by
 * customers. The owner then accepts the link, sets a password, and invites their own staff and members.
 */
export async function createGym(owner: pg.Client, input: CreateGymInput, mailer?: Mailer): Promise<CreatedGym> {
  const email = input.ownerEmail.trim().toLowerCase();
  const token = newInviteToken();
  await owner.query("begin");
  let gymId: string;
  let expiresAt: Date;
  try {
    const gym = await owner.query<{ id: string }>("insert into core.gym (name, timezone) values ($1, $2) returning id", [input.name.trim(), input.timezone ?? "Asia/Kolkata"]);
    gymId = gym.rows[0]?.id ?? "";
    await owner.query("insert into core.gym_theme (gym_id) values ($1)", [gymId]);
    const invitation = await owner.query<{ expires_at: Date }>(
      "insert into core.invitation (gym_id, kind, email, staff_role, token_hash, expires_at) values ($1, 'staff', $2, 'owner', $3, now() + $4::interval) returning expires_at",
      [gymId, email, hashInviteToken(token), `${INVITATION_DAYS} days`],
    );
    expiresAt = invitation.rows[0]?.expires_at ?? new Date();
    await owner.query("commit");
  } catch (error) {
    await owner.query("rollback");
    throw error;
  }
  const link = inviteLink(input.publicAppUrl, token);
  let emailSent = false;
  if (mailer) {
    try {
      await mailer.send(invitationEmail({ to: email, gymName: input.name.trim(), kind: "staff", staffRole: "owner", link, expiresAt, primaryColor: "#4FD1C5" }));
      emailSent = true;
    } catch {
      emailSent = false;
    }
  }
  return { gymId, inviteLink: link, expiresAt, emailSent };
}
