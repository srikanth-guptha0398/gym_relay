import { z } from "zod";

export const StaffRole = z.enum(["owner", "admin", "trainer", "reception"]);
export type StaffRole = z.infer<typeof StaffRole>;

export const MemberStatus = z.enum(["pending", "active", "paused", "expired", "archived"]);
export type MemberStatus = z.infer<typeof MemberStatus>;

/** A hex colour such as #4FD1C5, always upper case. */
export const HexColor = z.string().regex(/^#[0-9A-F]{6}$/);

export const StaffContext = z.object({
  gymId: z.uuid(),
  gymName: z.string(),
  role: StaffRole,
  primaryColor: HexColor,
});
export type StaffContext = z.infer<typeof StaffContext>;

export const MemberContext = z.object({
  gymId: z.uuid(),
  gymName: z.string(),
  memberId: z.uuid(),
  status: MemberStatus,
  primaryColor: HexColor,
});
export type MemberContext = z.infer<typeof MemberContext>;

/** Who the signed-in person is, and every gym they belong to in each role. Contexts stay separate per gym. */
export const Me = z.object({
  user: z.object({ id: z.uuid(), email: z.string().nullable(), displayName: z.string().nullable() }),
  staff: z.array(StaffContext),
  member: z.array(MemberContext),
});
export type Me = z.infer<typeof Me>;
