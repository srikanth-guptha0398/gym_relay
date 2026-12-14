import { z } from "zod";
import { StaffRole } from "./me.js";

const email = z.string().trim().max(254).pipe(z.email()).transform((value) => value.toLowerCase());

export const StaffMember = z.object({
  staffId: z.uuid(),
  userId: z.uuid(),
  displayName: z.string(),
  role: StaffRole,
  status: z.enum(["active", "removed"]),
});
export type StaffMember = z.infer<typeof StaffMember>;

export const StaffList = z.object({ items: z.array(StaffMember) });

export const InviteStaffRequest = z.object({ email, role: StaffRole }).strict();
export type InviteStaffRequest = z.infer<typeof InviteStaffRequest>;

export const UpdateStaffRequest = z
  .object({ role: StaffRole.optional(), status: z.enum(["active", "removed"]).optional() })
  .strict()
  .refine((value) => value.role !== undefined || value.status !== undefined, "Nothing to change.");
export type UpdateStaffRequest = z.infer<typeof UpdateStaffRequest>;
