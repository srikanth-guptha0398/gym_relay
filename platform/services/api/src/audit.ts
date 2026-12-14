import type { Queryable } from "./db.js";

/**
 * Records who did what, as the signed-in person, in the same transaction as the change. Details hold identifiers and
 * codes only: never names, emails, measurements or health notes.
 */
export async function audit(q: Queryable, gymId: string | null, action: string, targetType: string | null, targetId: string | null, details: Record<string, unknown> = {}): Promise<void> {
  await q.query("insert into core.audit_event (gym_id, actor_user_id, action, target_type, target_id, details) values ($1, app.actor_id(), $2, $3, $4, $5)", [
    gymId,
    action,
    targetType,
    targetId,
    JSON.stringify(details),
  ]);
}
