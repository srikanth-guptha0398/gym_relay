import { z } from "zod";
import { MemberStatus } from "./me.js";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional();

const optionalEmail = z
  .string()
  .trim()
  .max(254)
  .transform((value) => (value.length === 0 ? null : value.toLowerCase()))
  .pipe(z.email().nullable())
  .optional();

const date = z.iso.date();
const optionalDate = z
  .union([date, z.literal("")])
  .transform((value) => (value === "" ? null : value))
  .nullable()
  .optional();

export const Member = z.object({
  id: z.uuid(),
  fullName: z.string(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  memberNumber: z.string().nullable(),
  status: MemberStatus,
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  /** True once the person has accepted an invitation and has an account. */
  hasAccount: z.boolean(),
  /** The state of the latest invitation, if one was sent. */
  invitation: z.enum(["pending", "accepted", "revoked", "expired"]).nullable(),
});
export type Member = z.infer<typeof Member>;

export const MemberList = z.object({ items: z.array(Member), nextCursor: z.string().nullable() });
export type MemberList = z.infer<typeof MemberList>;

export const ListMembersQuery = z.object({
  query: z.string().trim().max(80).optional(),
  status: MemberStatus.optional(),
  cursor: z.string().max(300).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const CreateMemberRequest = z
  .object({
    fullName: z.string().trim().min(1).max(80),
    email: optionalEmail,
    phone: optionalText(30),
    memberNumber: optionalText(20),
    startDate: optionalDate,
    endDate: optionalDate,
    status: MemberStatus.exclude(["archived"]).optional(),
  })
  .strict();
export type CreateMemberRequest = z.infer<typeof CreateMemberRequest>;

export const UpdateMemberRequest = z
  .object({
    fullName: z.string().trim().min(1).max(80).optional(),
    email: optionalEmail,
    phone: optionalText(30),
    memberNumber: optionalText(20),
    startDate: optionalDate,
    endDate: optionalDate,
    status: MemberStatus.optional(),
  })
  .strict()
  .refine((value) => Object.values(value).some((v) => v !== undefined), "Nothing to change.");
export type UpdateMemberRequest = z.infer<typeof UpdateMemberRequest>;

/** Limits for a roster import, so one request cannot be used to exhaust the service. */
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_BYTES = 1_000_000;
/** Invitation emails sent by one import. The rest can be invited afterwards in smaller groups. */
export const MAX_IMPORT_INVITATIONS = 100;

export const ImportRequest = z.object({ csv: z.string().min(1).max(MAX_IMPORT_BYTES), sendInvitations: z.boolean().default(false) }).strict();
export type ImportRequest = z.infer<typeof ImportRequest>;

export const ImportRow = z.object({
  line: z.number().int(),
  outcome: z.enum(["ok", "duplicate_in_file", "already_member", "invalid"]),
  problems: z.array(z.string()),
  data: z.object({ fullName: z.string(), email: z.string().nullable(), phone: z.string().nullable(), memberNumber: z.string().nullable(), startDate: z.string().nullable(), endDate: z.string().nullable() }).nullable(),
});
export const ImportPreview = z.object({
  rows: z.array(ImportRow),
  summary: z.object({ total: z.number().int(), ok: z.number().int(), skipped: z.number().int() }),
  /** Column headers that were recognised, so the person can see what the file was understood as. */
  columns: z.array(z.string()),
});
export type ImportPreview = z.infer<typeof ImportPreview>;
/** `notInvited` counts members with an email who were not sent an invitation (over the per-import limit); invite them afterwards. */
export const ImportResult = z.object({ created: z.number().int(), skipped: z.number().int(), invited: z.number().int(), invitationEmailsFailed: z.number().int(), notInvited: z.number().int() });
export type ImportResult = z.infer<typeof ImportResult>;
