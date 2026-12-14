import { z } from "zod";
import { HexColor } from "./me.js";

/** Accepts #rrggbb in either case and always produces upper case, which is what is stored. */
export const HexColorInput = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #4FD1C5.")
  .transform((value) => value.toUpperCase());

export const Gym = z.object({
  id: z.uuid(),
  name: z.string(),
  timezone: z.string(),
  status: z.enum(["active", "suspended"]),
  primaryColor: HexColor,
});
export type Gym = z.infer<typeof Gym>;

export const UpdateGym = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    timezone: z.string().trim().min(1).max(64).optional(),
  })
  .strict()
  .refine((value) => value.name !== undefined || value.timezone !== undefined, "Nothing to change.");
export type UpdateGym = z.infer<typeof UpdateGym>;

export const UpdateTheme = z.object({ primaryColor: HexColorInput }).strict();
export type UpdateTheme = z.infer<typeof UpdateTheme>;

/** The numbers on the dashboard's home page, scoped to what the signed-in role may see (a trainer sees assigned members only). */
export const Overview = z.object({
  gymId: z.uuid(),
  /** The gym-local date these numbers are for. */
  date: z.string(),
  members: z.object({ total: z.number().int(), active: z.number().int(), paused: z.number().int(), expired: z.number().int(), withAccount: z.number().int() }),
  visitsToday: z.number().int(),
  /** Null for roles that cannot see invitations. */
  pendingInvitations: z.number().int().nullable(),
  staff: z.number().int(),
});
export type Overview = z.infer<typeof Overview>;
