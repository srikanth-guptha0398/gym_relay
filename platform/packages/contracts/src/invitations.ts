import { z } from "zod";
import { NewPassword, Session } from "./auth.js";
import { HexColor, StaffRole } from "./me.js";

export const InvitationState = z.enum(["pending", "accepted", "revoked", "expired"]);

export const InvitationSummary = z.object({
  id: z.uuid(),
  kind: z.enum(["staff", "member"]),
  email: z.string(),
  staffRole: StaffRole.nullable(),
  memberId: z.uuid().nullable(),
  status: InvitationState,
  expiresAt: z.string(),
  lastSentAt: z.string().nullable(),
  sendCount: z.number().int(),
});
export type InvitationSummary = z.infer<typeof InvitationSummary>;
export const InvitationList = z.object({ items: z.array(InvitationSummary) });

/** The invitation link carries this token. It is long and random; only its hash is stored. */
export const InvitationToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

/** What the person holding an invitation link sees before accepting. */
export const InvitationLookup = z.object({
  status: InvitationState,
  kind: z.enum(["staff", "member"]),
  staffRole: StaffRole.nullable(),
  email: z.string(),
  gymName: z.string(),
  primaryColor: HexColor,
  expiresAt: z.string(),
});
export type InvitationLookup = z.infer<typeof InvitationLookup>;

export const LookupQuery = z.object({ token: InvitationToken });

export const AcceptInvitationRequest = z
  .object({ token: InvitationToken, password: NewPassword, displayName: z.string().trim().min(1).max(80) })
  .strict();
export type AcceptInvitationRequest = z.infer<typeof AcceptInvitationRequest>;

export const AcceptExistingRequest = z.object({ token: InvitationToken }).strict();
export type AcceptExistingRequest = z.infer<typeof AcceptExistingRequest>;

export const AcceptResponse = z.object({
  session: Session.nullable(),
  gymId: z.uuid(),
  kind: z.enum(["staff", "member"]),
});
export type AcceptResponse = z.infer<typeof AcceptResponse>;
