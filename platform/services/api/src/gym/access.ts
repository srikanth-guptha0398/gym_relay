import type { Queryable } from "../db.js";
import { AppError } from "../errors.js";

export type StaffRole = "owner" | "admin" | "trainer" | "reception";
export const ALL_STAFF: readonly StaffRole[] = ["owner", "admin", "trainer", "reception"];
export const MANAGERS: readonly StaffRole[] = ["owner", "admin"];
export const FRONT_DESK: readonly StaffRole[] = ["owner", "admin", "reception"];

/**
 * Checks, inside the request's transaction, that the signed-in person is allowed to act in a gym in one of the given
 * roles, and returns their role. Answers 404 for a gym they have no relation to (so gym ids cannot be probed) and 403 for
 * a gym they belong to but may not manage. Row-level security enforces the same rules underneath; this gives the clear answer.
 */
export async function requireStaff(q: Queryable, gymId: string, allowed: readonly StaffRole[] = ALL_STAFF): Promise<StaffRole> {
  const result = await q.query<{ role: StaffRole | null; is_member: boolean }>("select core.actor_staff_role($1) as role, core.actor_is_member($1) as is_member", [gymId]);
  const row = result.rows[0];
  const role = row?.role ?? null;
  if (role === null) {
    if (row?.is_member) throw new AppError("forbidden", "You do not have permission to do that.");
    throw new AppError("not_found", "That gym does not exist.");
  }
  if (!allowed.includes(role)) throw new AppError("forbidden", "You do not have permission to do that.");
  return role;
}

/** Staff or member of the gym: used for reading the gym's name and colour. */
export async function requireBelonging(q: Queryable, gymId: string): Promise<void> {
  const result = await q.query<{ staff: boolean; member: boolean }>("select core.actor_is_staff($1) as staff, core.actor_is_member($1) as member", [gymId]);
  const row = result.rows[0];
  if (!row?.staff && !row?.member) throw new AppError("not_found", "That gym does not exist.");
}
