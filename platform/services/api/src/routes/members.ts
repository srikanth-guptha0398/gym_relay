import {
  CreateMemberRequest,
  ImportPreview,
  ImportRequest,
  ImportResult,
  InvitationSummary,
  ListMembersQuery,
  MAX_IMPORT_INVITATIONS,
  Member,
  MemberList,
  UpdateMemberRequest,
} from "@gymrelay/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Db, Queryable } from "../db.js";
import { AppError } from "../errors.js";
import { ALL_STAFF, FRONT_DESK, requireStaff } from "../gym/access.js";
import { issueInvitation, sendInvitation, type IssuedInvitation } from "../invitations/service.js";
import type { Mailer } from "../mail/mailer.js";
import { checkRoster, nextMemberNumbers, toPreview } from "../members/roster.js";
import { summaryOf } from "./staff.js";

const GymParams = z.object({ gymId: z.uuid() });
const MemberParams = z.object({ gymId: z.uuid(), memberId: z.uuid() });
const Created = z.object({ invitation: InvitationSummary, emailSent: z.boolean() });

interface MemberRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  member_number: string | null;
  status: Member["status"];
  start_date: string | null;
  end_date: string | null;
  has_account: boolean;
  invitation: Member["invitation"];
}

const SELECT_MEMBER = `
  select m.id, m.full_name, m.email, m.phone, m.member_number, m.status, m.start_date::text as start_date, m.end_date::text as end_date,
         (m.user_id is not null) as has_account, inv.status as invitation
    from core.member_membership m
    left join lateral (select i.status from core.invitation i where i.member_id = m.id order by i.created_at desc limit 1) inv on true`;

const toMember = (r: MemberRow): Member => ({
  id: r.id,
  fullName: r.full_name,
  email: r.email,
  phone: r.phone,
  memberNumber: r.member_number,
  status: r.status,
  startDate: r.start_date,
  endDate: r.end_date,
  hasAccount: r.has_account,
  invitation: r.invitation,
});

async function readMember(q: Queryable, gymId: string, memberId: string): Promise<Member> {
  const result = await q.query<MemberRow>(`${SELECT_MEMBER} where m.gym_id = $1 and m.id = $2`, [gymId, memberId]);
  const row = result.rows[0];
  if (!row) throw new AppError("not_found", "That member does not exist.");
  return toMember(row);
}

const escapeLike = (text: string): string => text.replace(/[\\%_]/g, (c) => `\\${c}`);
const encodeCursor = (name: string, id: string): string => Buffer.from(JSON.stringify([name, id])).toString("base64url");
function decodeCursor(cursor: string): [string, string] {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (Array.isArray(parsed) && typeof parsed[0] === "string" && typeof parsed[1] === "string" && z.uuid().safeParse(parsed[1]).success) return [parsed[0], parsed[1]];
  } catch {
    // fall through
  }
  throw new AppError("validation_failed", "That page marker is not valid.");
}

export interface MemberRouteDeps {
  db: Db;
  mailer: Mailer;
  publicAppUrl: string;
}

/** The gym's roster: search, add, edit, import from a spreadsheet, and invite to the app. */
export const memberRoutes: FastifyPluginAsync<MemberRouteDeps> = async (app, { db, mailer, publicAppUrl }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const auth = { preHandler: app.authenticate };
  const actorId = (request: { identity: { userId: string } | null }): string => {
    if (!request.identity) throw new AppError("unauthenticated", "Please sign in again.");
    return request.identity.userId;
  };

  typed.get("/gyms/:gymId/members", { ...auth, schema: { params: GymParams, querystring: ListMembersQuery, response: { 200: MemberList } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      await requireStaff(q, request.params.gymId, ALL_STAFF);
      const { query, status, cursor, limit } = request.query;
      const values: unknown[] = [request.params.gymId];
      const where: string[] = ["m.gym_id = $1"];
      if (status) {
        values.push(status);
        where.push(`m.status = $${values.length}`);
      }
      if (query && query.length > 0) {
        values.push(`%${escapeLike(query)}%`);
        const p = `$${values.length}`;
        where.push(`(m.full_name ilike ${p} escape '\\' or m.email ilike ${p} escape '\\' or m.member_number ilike ${p} escape '\\' or m.phone ilike ${p} escape '\\')`);
      }
      if (cursor) {
        const [name, id] = decodeCursor(cursor);
        values.push(name, id);
        where.push(`(lower(m.full_name), m.id) > ($${values.length - 1}, $${values.length}::uuid)`);
      }
      values.push(limit + 1);
      // RLS decides which rows this person may see: the whole gym for owner, admin and reception; assigned members for a trainer.
      const result = await q.query<MemberRow>(`${SELECT_MEMBER} where ${where.join(" and ")} order by lower(m.full_name), m.id limit $${values.length}`, values);
      const page = result.rows.slice(0, limit);
      const last = page[page.length - 1];
      return { items: page.map(toMember), nextCursor: result.rows.length > limit && last ? encodeCursor(last.full_name.toLowerCase(), last.id) : null };
    }),
  );

  typed.get("/gyms/:gymId/members/:memberId", { ...auth, schema: { params: MemberParams, response: { 200: Member } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      await requireStaff(q, request.params.gymId, ALL_STAFF);
      // Row-level security hides members a trainer is not assigned to, so those answer 404 like members that do not exist.
      return readMember(q, request.params.gymId, request.params.memberId);
    }),
  );

  typed.post("/gyms/:gymId/members", { ...auth, schema: { params: GymParams, body: CreateMemberRequest, response: { 201: Member } } }, async (request, reply) => {
    const member = await db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId } = request.params;
      await requireStaff(q, gymId, FRONT_DESK);
      const b = request.body;
      const number = b.memberNumber ?? (await nextMemberNumbers(q, gymId, 1))[0] ?? null;
      const created = await q.query<{ id: string }>(
        "insert into core.member_membership (gym_id, full_name, email, phone, member_number, status, start_date, end_date) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id",
        [gymId, b.fullName, b.email ?? null, b.phone ?? null, number, b.status ?? "active", b.startDate ?? null, b.endDate ?? null],
      );
      const id = created.rows[0]?.id ?? "";
      await audit(q, gymId, "member.created", "member", id);
      return readMember(q, gymId, id);
    });
    return reply.status(201).send(member);
  });

  typed.patch("/gyms/:gymId/members/:memberId", { ...auth, schema: { params: MemberParams, body: UpdateMemberRequest, response: { 200: Member } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId, memberId } = request.params;
      await requireStaff(q, gymId, FRONT_DESK);
      const current = await q.query<{ user_id: string | null; email: string | null }>("select user_id, email from core.member_membership where id = $1 and gym_id = $2 for update", [memberId, gymId]);
      const row = current.rows[0];
      if (!row) throw new AppError("not_found", "That member does not exist.");
      const b = request.body;
      if (b.email !== undefined && b.email !== row.email && row.user_id !== null) {
        throw new AppError("conflict", "This member already has an account, so their email cannot be changed here.");
      }
      const columns: [string, unknown][] = [
        ["full_name", b.fullName],
        ["email", b.email],
        ["phone", b.phone],
        ["member_number", b.memberNumber],
        ["start_date", b.startDate],
        ["end_date", b.endDate],
        ["status", b.status],
      ];
      const changed = columns.filter(([, value]) => value !== undefined);
      const sets = changed.map(([column], i) => `${column} = $${i + 3}`);
      await q.query(`update core.member_membership set ${sets.join(", ")} where id = $1 and gym_id = $2`, [memberId, gymId, ...changed.map(([, value]) => value)]);
      await audit(q, gymId, b.status !== undefined ? "member.status_changed" : "member.updated", "member", memberId, { fields: changed.map(([c]) => c), status: b.status ?? null });
      return readMember(q, gymId, memberId);
    }),
  );

  typed.post("/gyms/:gymId/members/:memberId/invitation", { ...auth, schema: { params: MemberParams, response: { 201: Created } } }, async (request, reply) => {
    const userId = actorId(request);
    const { gymId, memberId } = request.params;
    const issued = await db.withActor({ userId }, async (q) => {
      await requireStaff(q, gymId, FRONT_DESK);
      const m = await q.query<{ email: string | null; user_id: string | null; status: string }>("select email, user_id, status from core.member_membership where id = $1 and gym_id = $2 for update", [memberId, gymId]);
      const row = m.rows[0];
      if (!row) throw new AppError("not_found", "That member does not exist.");
      if (row.user_id !== null) throw new AppError("conflict", "This member already has an account.");
      if (!row.email) throw new AppError("validation_failed", "Add an email address for this member first.", { field: "email" });
      if (row.status === "archived") throw new AppError("conflict", "Archived members cannot be invited.");
      return issueInvitation(q, { gymId, kind: "member", email: row.email, memberId });
    });
    const emailSent = await sendInvitation({ db, mailer, publicAppUrl, actorUserId: userId, log: request.log }, issued);
    return reply.status(201).send({ invitation: summaryOf(issued, "member", memberId), emailSent });
  });

  typed.post("/gyms/:gymId/members/import/preview", { ...auth, schema: { params: GymParams, body: ImportRequest, response: { 200: ImportPreview } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      await requireStaff(q, request.params.gymId, FRONT_DESK);
      const { columns, rows } = await checkRoster(q, request.params.gymId, request.body.csv);
      return toPreview(columns, rows);
    }),
  );

  typed.post("/gyms/:gymId/members/import", { ...auth, schema: { params: GymParams, body: ImportRequest, response: { 200: ImportResult } } }, async (request) => {
    const userId = actorId(request);
    const { gymId } = request.params;
    const { created, skipped, toInvite, notInvited } = await db.withActor({ userId }, async (q) => {
      await requireStaff(q, gymId, FRONT_DESK);
      // The server checks the file again; it never trusts an earlier preview.
      const { rows } = await checkRoster(q, gymId, request.body.csv);
      const ok = rows.filter((r) => r.outcome === "ok");
      const reserved = new Set(ok.map((r) => r.memberNumber).filter((n): n is string => n !== null));
      const needNumbers = ok.filter((r) => r.memberNumber === null).length;
      const generated = needNumbers > 0 ? await nextMemberNumbers(q, gymId, needNumbers, reserved) : [];
      let next = 0;
      const ids: { id: string; email: string | null }[] = [];
      for (const row of ok) {
        const number = row.memberNumber ?? generated[next++] ?? null;
        const inserted = await q.query<{ id: string }>(
          "insert into core.member_membership (gym_id, full_name, email, phone, member_number, status, start_date, end_date) values ($1,$2,$3,$4,$5,'active',$6,$7) returning id",
          [gymId, row.fullName, row.email, row.phone, number, row.startDate, row.endDate],
        );
        ids.push({ id: inserted.rows[0]?.id ?? "", email: row.email });
      }
      await audit(q, gymId, "member.imported", "gym", gymId, { created: ok.length, skipped: rows.length - ok.length });

      const invitable = request.body.sendInvitations ? ids.filter((m) => m.email !== null) : [];
      const chosen = invitable.slice(0, MAX_IMPORT_INVITATIONS);
      const issuedList: IssuedInvitation[] = [];
      for (const member of chosen) issuedList.push(await issueInvitation(q, { gymId, kind: "member", email: member.email as string, memberId: member.id }));
      return { created: ok.length, skipped: rows.length - ok.length, toInvite: issuedList, notInvited: invitable.length - chosen.length };
    });

    let invited = 0;
    let failed = 0;
    for (const issued of toInvite) {
      if (await sendInvitation({ db, mailer, publicAppUrl, actorUserId: userId, log: request.log }, issued)) invited += 1;
      else failed += 1;
    }
    return { created, skipped, invited, invitationEmailsFailed: failed, notInvited };
  });
};
