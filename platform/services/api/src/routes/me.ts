import { Me } from "@gymrelay/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { Db } from "../db.js";
import { AppError } from "../errors.js";

/** Who is signed in and which gyms they belong to, in which role. Built from the database, never from token claims. */
export const meRoutes: FastifyPluginAsync<{ db: Db }> = async (app, { db }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get("/me", { preHandler: app.authenticate, schema: { response: { 200: Me } } }, async (request) => {
    const identity = request.identity;
    if (!identity) throw new AppError("unauthenticated", "Please sign in again.");
    return db.withActor({ userId: identity.userId }, async (q) => {
      const profile = await q.query<{ display_name: string }>("select display_name from core.user_profile where user_id = app.actor_id()");
      const staff = await q.query<{ gym_id: string; gym_name: string; role: "owner" | "admin" | "trainer" | "reception"; primary_color: string }>(
        `select sm.gym_id, g.name as gym_name, sm.role, coalesce(t.primary_color, '#4FD1C5') as primary_color
           from core.staff_membership sm
           join core.gym g on g.id = sm.gym_id
           left join core.gym_theme t on t.gym_id = g.id
          where sm.user_id = app.actor_id() and sm.status = 'active'
          order by g.name, sm.role`,
      );
      const member = await q.query<{ gym_id: string; gym_name: string; member_id: string; status: "pending" | "active" | "paused" | "expired" | "archived"; primary_color: string }>(
        `select m.gym_id, g.name as gym_name, m.id as member_id, m.status, coalesce(t.primary_color, '#4FD1C5') as primary_color
           from core.member_membership m
           join core.gym g on g.id = m.gym_id
           left join core.gym_theme t on t.gym_id = g.id
          where m.user_id = app.actor_id() and m.status <> 'archived'
          order by g.name`,
      );
      return {
        user: { id: identity.userId, email: identity.email, displayName: profile.rows[0]?.display_name ?? null },
        staff: staff.rows.map((r) => ({ gymId: r.gym_id, gymName: r.gym_name, role: r.role, primaryColor: r.primary_color })),
        member: member.rows.map((r) => ({ gymId: r.gym_id, gymName: r.gym_name, memberId: r.member_id, status: r.status, primaryColor: r.primary_color })),
      };
    });
  });
};
