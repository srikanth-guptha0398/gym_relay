import { checkBrandColor, Gym, Overview, UpdateGym, UpdateTheme } from "@gymrelay/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Db, Queryable } from "../db.js";
import { AppError } from "../errors.js";
import { ALL_STAFF, MANAGERS, requireBelonging, requireStaff } from "../gym/access.js";

const Params = z.object({ gymId: z.uuid() });

const validTimezone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

async function readGym(q: Queryable, gymId: string): Promise<Gym> {
  const result = await q.query<{ id: string; name: string; timezone: string; status: "active" | "suspended"; primary_color: string }>(
    "select g.id, g.name, g.timezone, g.status, coalesce(t.primary_color, '#4FD1C5') as primary_color from core.gym g left join core.gym_theme t on t.gym_id = g.id where g.id = $1",
    [gymId],
  );
  const row = result.rows[0];
  if (!row) throw new AppError("not_found", "That gym does not exist.");
  return { id: row.id, name: row.name, timezone: row.timezone, status: row.status, primaryColor: row.primary_color };
}

/** The gym's name, time zone and brand colour. Members and staff read it; owner and admin change it. */
export const gymRoutes: FastifyPluginAsync<{ db: Db }> = async (app, { db }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const auth = { preHandler: app.authenticate };
  const actor = (request: { identity: { userId: string } | null }) => {
    if (!request.identity) throw new AppError("unauthenticated", "Please sign in again.");
    return { userId: request.identity.userId };
  };

  typed.get("/gyms/:gymId", { ...auth, schema: { params: Params, response: { 200: Gym } } }, async (request) =>
    db.withActor(actor(request), async (q) => {
      await requireBelonging(q, request.params.gymId);
      return readGym(q, request.params.gymId);
    }),
  );

  typed.patch("/gyms/:gymId", { ...auth, schema: { params: Params, body: UpdateGym, response: { 200: Gym } } }, async (request) =>
    db.withActor(actor(request), async (q) => {
      const { gymId } = request.params;
      await requireStaff(q, gymId, MANAGERS);
      const { name, timezone } = request.body;
      if (timezone !== undefined && !validTimezone(timezone)) throw new AppError("validation_failed", "That time zone is not recognised.", { field: "timezone" });
      const result = await q.query("update core.gym set name = coalesce($2, name), timezone = coalesce($3, timezone) where id = $1", [gymId, name ?? null, timezone ?? null]);
      if (result.rowCount === 0) throw new AppError("not_found", "That gym does not exist.");
      await audit(q, gymId, "gym.updated", "gym", gymId, { fields: Object.keys(request.body) });
      return readGym(q, gymId);
    }),
  );

  typed.put("/gyms/:gymId/theme", { ...auth, schema: { params: Params, body: UpdateTheme, response: { 200: Gym } } }, async (request) =>
    db.withActor(actor(request), async (q) => {
      const { gymId } = request.params;
      await requireStaff(q, gymId, MANAGERS);
      const { primaryColor } = request.body;
      const check = checkBrandColor(primaryColor);
      if (!check?.ok) {
        throw new AppError("validation_failed", "That colour would make text hard to read in the app. Pick a lighter or brighter one.", {
          field: "primaryColor",
          problems: check?.problems ?? ["invalid"],
          contrastOnBackground: check ? Number(check.onBackground.toFixed(2)) : null,
          contrastOfBestLabel: check ? Number(check.bestLabel.toFixed(2)) : null,
        });
      }
      const result = await q.query("update core.gym_theme set primary_color = $2, updated_by = app.actor_id() where gym_id = $1", [gymId, primaryColor]);
      if (result.rowCount === 0) throw new AppError("not_found", "That gym does not exist.");
      await audit(q, gymId, "theme.updated", "gym", gymId, { primaryColor });
      return readGym(q, gymId);
    }),
  );

  typed.get("/gyms/:gymId/overview", { ...auth, schema: { params: Params, response: { 200: Overview } } }, async (request) =>
    db.withActor(actor(request), async (q) => {
      const { gymId } = request.params;
      const role = await requireStaff(q, gymId, ALL_STAFF);
      // Row-level security narrows every count to what this role may see.
      const day = await q.query<{ d: string }>("select (now() at time zone timezone)::date::text as d from core.gym where id = $1", [gymId]);
      const date = day.rows[0]?.d;
      if (!date) throw new AppError("not_found", "That gym does not exist.");
      const members = await q.query<{ total: string; active: string; paused: string; expired: string; with_account: string }>(
        `select count(*) filter (where status <> 'archived')::text as total,
                count(*) filter (where status = 'active')::text as active,
                count(*) filter (where status = 'paused')::text as paused,
                count(*) filter (where status = 'expired')::text as expired,
                count(*) filter (where status <> 'archived' and user_id is not null)::text as with_account
           from core.member_membership where gym_id = $1`,
        [gymId],
      );
      const visits = await q.query<{ n: string }>("select count(*)::text as n from core.attendance where gym_id = $1 and attendance_date = $2 and voided_at is null", [gymId, date]);
      const staff = await q.query<{ n: string }>("select count(*)::text as n from core.staff_membership where gym_id = $1 and status = 'active'", [gymId]);
      let pending: number | null = null;
      if (role !== "trainer") {
        const invitations = await q.query<{ n: string }>("select count(*)::text as n from core.invitation where gym_id = $1 and status = 'pending' and expires_at > now()", [gymId]);
        pending = Number(invitations.rows[0]?.n ?? 0);
      }
      const m = members.rows[0];
      return {
        gymId,
        date,
        members: { total: Number(m?.total ?? 0), active: Number(m?.active ?? 0), paused: Number(m?.paused ?? 0), expired: Number(m?.expired ?? 0), withAccount: Number(m?.with_account ?? 0) },
        visitsToday: Number(visits.rows[0]?.n ?? 0),
        pendingInvitations: pending,
        staff: Number(staff.rows[0]?.n ?? 0),
      };
    }),
  );
};
