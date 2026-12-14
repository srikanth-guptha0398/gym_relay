import { InvitationSummary, InviteStaffRequest, StaffList, StaffMember, UpdateStaffRequest } from "@gymrelay/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Db } from "../db.js";
import { AppError } from "../errors.js";
import { ALL_STAFF, MANAGERS, requireStaff } from "../gym/access.js";
import { issueInvitation, sendInvitation, type IssuedInvitation } from "../invitations/service.js";
import type { Mailer } from "../mail/mailer.js";

const GymParams = z.object({ gymId: z.uuid() });
const StaffParams = z.object({ gymId: z.uuid(), staffId: z.uuid() });
const Created = z.object({ invitation: InvitationSummary, emailSent: z.boolean() });

export const summaryOf = (issued: IssuedInvitation, kind: "staff" | "member", memberId: string | null): InvitationSummary => ({
  id: issued.invitationId,
  kind,
  email: issued.email,
  staffRole: issued.staffRole,
  memberId,
  status: "pending",
  expiresAt: issued.expiresAt.toISOString(),
  lastSentAt: null,
  sendCount: 0,
});

export interface StaffRouteDeps {
  db: Db;
  mailer: Mailer;
  publicAppUrl: string;
}

export const staffRoutes: FastifyPluginAsync<StaffRouteDeps> = async (app, { db, mailer, publicAppUrl }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const auth = { preHandler: app.authenticate };
  const actorId = (request: { identity: { userId: string } | null }): string => {
    if (!request.identity) throw new AppError("unauthenticated", "Please sign in again.");
    return request.identity.userId;
  };

  typed.get("/gyms/:gymId/staff", { ...auth, schema: { params: GymParams, response: { 200: StaffList } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      await requireStaff(q, request.params.gymId, ALL_STAFF);
      const result = await q.query<{ id: string; user_id: string; display_name: string | null; role: StaffMember["role"]; status: StaffMember["status"] }>(
        `select sm.id, sm.user_id, p.display_name, sm.role, sm.status
           from core.staff_membership sm
           left join core.user_profile p on p.user_id = sm.user_id
          where sm.gym_id = $1
          order by (sm.status = 'removed'), array_position(array['owner','admin','trainer','reception'], sm.role), lower(coalesce(p.display_name, ''))`,
        [request.params.gymId],
      );
      return { items: result.rows.map((r) => ({ staffId: r.id, userId: r.user_id, displayName: r.display_name ?? "Unnamed", role: r.role, status: r.status })) };
    }),
  );

  typed.post("/gyms/:gymId/staff/invitations", { ...auth, schema: { params: GymParams, body: InviteStaffRequest, response: { 201: Created } } }, async (request, reply) => {
    const userId = actorId(request);
    const { gymId } = request.params;
    const issued = await db.withActor({ userId }, async (q) => {
      const role = await requireStaff(q, gymId, MANAGERS);
      if (role === "admin" && request.body.role === "owner") throw new AppError("forbidden", "Only an owner can invite another owner.");
      return issueInvitation(q, { gymId, kind: "staff", email: request.body.email, staffRole: request.body.role });
    });
    const emailSent = await sendInvitation({ db, mailer, publicAppUrl, actorUserId: userId, log: request.log }, issued);
    return reply.status(201).send({ invitation: summaryOf(issued, "staff", null), emailSent });
  });

  typed.patch("/gyms/:gymId/staff/:staffId", { ...auth, schema: { params: StaffParams, body: UpdateStaffRequest, response: { 200: StaffMember } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId, staffId } = request.params;
      const actorRole = await requireStaff(q, gymId, MANAGERS);
      // Read first, without locking: row-level security hides rows a person may not change from a locking read, which
      // would turn "you may not change an owner" into "not found".
      const peek = await q.query<{ role: StaffMember["role"] }>("select role from core.staff_membership where id = $1 and gym_id = $2", [staffId, gymId]);
      if (!peek.rows[0]) throw new AppError("not_found", "That team member does not exist.");
      if (actorRole === "admin" && peek.rows[0].role === "owner") throw new AppError("forbidden", "Only an owner can change an owner.");
      if (actorRole === "admin" && request.body.role === "owner") throw new AppError("forbidden", "Only an owner can make someone an owner.");
      const target = await q.query<{ id: string; user_id: string; role: StaffMember["role"]; status: StaffMember["status"] }>(
        "select id, user_id, role, status from core.staff_membership where id = $1 and gym_id = $2 for update",
        [staffId, gymId],
      );
      const row = target.rows[0];
      if (!row) throw new AppError("not_found", "That team member does not exist.");

      const newRole = request.body.role ?? row.role;
      const newStatus = request.body.status ?? row.status;
      const losesOwnership = row.role === "owner" && row.status === "active" && (newRole !== "owner" || newStatus !== "active");
      if (losesOwnership) {
        const owners = await q.query<{ id: string }>("select id from core.staff_membership where gym_id = $1 and role = 'owner' and status = 'active' for update", [gymId]);
        if (owners.rows.length <= 1) throw new AppError("conflict", "A gym needs at least one owner. Make someone else an owner first.");
      }
      await q.query("update core.staff_membership set role = $3, status = $4 where id = $1 and gym_id = $2", [staffId, gymId, newRole, newStatus]);
      await audit(q, gymId, newStatus === "removed" && row.status === "active" ? "staff.removed" : "staff.updated", "staff", staffId, { role: newRole, status: newStatus });
      const profile = await q.query<{ display_name: string | null }>("select display_name from core.user_profile where user_id = $1", [row.user_id]);
      return { staffId, userId: row.user_id, displayName: profile.rows[0]?.display_name ?? "Unnamed", role: newRole, status: newStatus };
    }),
  );
};
