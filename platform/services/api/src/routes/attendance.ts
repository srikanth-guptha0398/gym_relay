import {
  AttendanceList,
  AttendanceQuery,
  ManualCheckInRequest,
  OwnAttendance,
  QR_WINDOW_SECONDS,
  QrKeyResponse,
  ScanRequest,
  ScanResult,
  VoidAttendanceRequest,
} from "@gymrelay/contracts";
import { randomUUID } from "node:crypto";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { audit } from "../audit.js";
import type { Db, Queryable } from "../db.js";
import { AppError } from "../errors.js";
import { ALL_STAFF, FRONT_DESK, MANAGERS, requireStaff } from "../gym/access.js";
import { deriveMemberKey, parsePayload, publicIdBytes, verifyTag } from "../qr/code.js";

const GymParams = z.object({ gymId: z.uuid() });
const GymQuery = z.object({ gymId: z.uuid() });
const AttendanceParams = z.object({ gymId: z.uuid(), attendanceId: z.uuid() });
const MemberParams = z.object({ gymId: z.uuid(), memberId: z.uuid() });

type Card = { memberId: string; fullName: string; memberNumber: string | null; status: string };
type Outcome = "credited" | "already_credited" | "rejected";
type Reason = "invalid_code" | "not_active" | "unknown_member";

const toResult = (outcome: Outcome, reason: Reason | null, card: Card | null, date: string | null, replayed = false): ScanResult => ({
  outcome,
  reason,
  replayed,
  member: card ? { id: card.memberId, fullName: card.fullName, memberNumber: card.memberNumber, status: card.status } : null,
  date,
});

const uuidFromBytes = (bytes: Buffer): string => {
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

async function card(q: Queryable, gymId: string, memberId: string): Promise<Card | null> {
  return (await q.query<{ r: Card | null }>("select core.scan_card($1, $2) as r", [gymId, memberId])).rows[0]?.r ?? null;
}

export interface AttendanceRouteDeps {
  db: Db;
  masterKey: Buffer;
  /** Milliseconds since the epoch; replaced in tests to check the 30-second windows. */
  now: () => number;
}

/** Rotating-QR attendance: the member's key, staff scanning, manual check-in, the day's list, voiding, key rotation. */
export const attendanceRoutes: FastifyPluginAsync<AttendanceRouteDeps> = async (app, { db, masterKey, now }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const auth = { preHandler: app.authenticate };
  const actorId = (request: { identity: { userId: string } | null }): string => {
    if (!request.identity) throw new AppError("unauthenticated", "Please sign in again.");
    return request.identity.userId;
  };
  const perUser = (max: number) => ({
    rateLimit: { max, timeWindow: "1 minute", hook: "preHandler" as const, keyGenerator: (r: { ip: string; identity?: { userId: string } | null }) => `${r.identity?.userId ?? r.ip}` },
  });

  // ---- the member's side ----------------------------------------------------------------------------------------------

  typed.get("/member/qr-key", { ...auth, schema: { querystring: GymQuery, response: { 200: QrKeyResponse } }, config: perUser(30) }, async (request, reply) => {
    const { gymId } = request.query;
    const row = await db.withActor({ userId: actorId(request) }, async (q) => {
      const r = await q.query<{ id: string; qr_public_id: string; qr_key_version: number; status: string; gym_status: string }>(
        `select m.id, m.qr_public_id, m.qr_key_version, m.status, g.status as gym_status
           from core.member_membership m join core.gym g on g.id = m.gym_id
          where m.gym_id = $1 and m.user_id = app.actor_id()`,
        [gymId],
      );
      return r.rows[0];
    });
    if (!row) throw new AppError("not_found", "You are not a member of that gym.");
    if (row.status !== "active" || row.gym_status !== "active") throw new AppError("forbidden", "Your membership is not active. Please speak to the gym.");
    // The key is this member's own and must never be cached by anything between the server and the phone.
    reply.header("cache-control", "no-store");
    const key = deriveMemberKey(masterKey, publicIdBytes(row.qr_public_id), row.qr_key_version);
    return { gymId, memberId: row.id, publicId: row.qr_public_id, keyVersion: row.qr_key_version, key: key.toString("base64"), serverTimeSeconds: Math.floor(now() / 1000), windowSeconds: QR_WINDOW_SECONDS as typeof QR_WINDOW_SECONDS };
  });

  typed.get("/member/attendance", { ...auth, schema: { querystring: GymQuery, response: { 200: OwnAttendance } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId } = request.query;
      const own = await q.query<{ id: string }>("select id from core.member_membership where gym_id = $1 and user_id = app.actor_id()", [gymId]);
      const memberId = own.rows[0]?.id;
      if (!memberId) throw new AppError("not_found", "You are not a member of that gym.");
      const recent = await q.query<{ d: string }>("select attendance_date::text as d from core.attendance where gym_id = $1 and member_id = $2 and voided_at is null order by attendance_date desc limit 31", [gymId, memberId]);
      const month = await q.query<{ n: string }>(
        `select count(*)::text as n from core.attendance a join core.gym g on g.id = a.gym_id
          where a.gym_id = $1 and a.member_id = $2 and a.voided_at is null and a.attendance_date >= date_trunc('month', now() at time zone g.timezone)::date`,
        [gymId, memberId],
      );
      return { gymId, thisMonth: Number(month.rows[0]?.n ?? 0), recentDates: recent.rows.map((r) => r.d) };
    }),
  );

  // ---- the staff side -------------------------------------------------------------------------------------------------

  typed.post("/gyms/:gymId/attendance/scan", { ...auth, schema: { params: GymParams, body: ScanRequest, response: { 200: ScanResult } }, config: perUser(120) }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId } = request.params;
      const { payload, eventId } = request.body;
      await requireStaff(q, gymId, ALL_STAFF);

      // A retry of a scan that already happened gets its original answer, whatever the payload says now: a code that has
      // since expired must not turn a credited visit into a failure on the retry.
      const earlier = await q.query<{ result: Outcome; reason: Reason | null; member_id: string | null }>(
        "select result, reason, member_id from core.scan_event where gym_id = $1 and event_id = $2 and scanner_user_id = app.actor_id()",
        [gymId, eventId],
      );
      const prior = earlier.rows[0];
      if (prior) return toResult(prior.result, prior.reason, prior.member_id ? await card(q, gymId, prior.member_id) : null, null, true);

      const reject = async (reason: Reason): Promise<ScanResult> => {
        await q.query("insert into core.scan_event (gym_id, event_id, scanner_user_id, result, reason) values ($1, $2, app.actor_id(), 'rejected', $3) on conflict (gym_id, event_id) do nothing", [gymId, eventId, reason]);
        return toResult("rejected", reason, null, null);
      };
      const parsed = parsePayload(payload);
      if (!parsed) return reject("invalid_code");
      // Unknown membership, another gym's code, and a wrong proof all look the same from here on.
      const found = await q.query<{ r: (Card & { keyVersion: number }) | null }>("select core.find_member_for_scan($1, $2) as r", [gymId, uuidFromBytes(parsed.publicId)]);
      const member = found.rows[0]?.r;
      if (!member) return reject("invalid_code");
      const window = verifyTag(deriveMemberKey(masterKey, parsed.publicId, member.keyVersion), parsed.publicId, parsed.tag, Math.floor(now() / 1000));
      if (window === null) return reject("invalid_code");

      const recorded = await q.query<{ r: { outcome: Outcome | "forbidden"; reason?: Reason; date?: string } }>("select core.record_scan($1, $2, $3, 'qr', $4) as r", [gymId, eventId, member.memberId, window]);
      const r = recorded.rows[0]?.r;
      if (!r || r.outcome === "forbidden") throw new AppError("forbidden", "You do not have permission to do that.");
      if (r.outcome !== "rejected") await audit(q, gymId, r.outcome === "credited" ? "attendance.credited" : "attendance.repeat_scan", "member", member.memberId, { source: "qr" });
      return toResult(r.outcome, r.reason ?? null, member, r.date ?? null);
    }),
  );

  typed.post("/gyms/:gymId/attendance/manual", { ...auth, schema: { params: GymParams, body: ManualCheckInRequest, response: { 200: ScanResult } }, config: perUser(120) }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId } = request.params;
      await requireStaff(q, gymId, FRONT_DESK);
      const recorded = await q.query<{ r: { outcome: Outcome | "forbidden"; reason?: Reason; date?: string; replayed?: boolean } }>("select core.record_scan($1, $2, $3, 'manual', null) as r", [gymId, request.body.eventId ?? randomUUID(), request.body.memberId]);
      const r = recorded.rows[0]?.r;
      if (!r || r.outcome === "forbidden") throw new AppError("forbidden", "You do not have permission to do that.");
      if (r.outcome === "credited") await audit(q, gymId, "attendance.credited", "member", request.body.memberId, { source: "manual" });
      return toResult(r.outcome, r.reason ?? null, await card(q, gymId, request.body.memberId), r.date ?? null, r.replayed === true);
    }),
  );

  typed.get("/gyms/:gymId/attendance", { ...auth, schema: { params: GymParams, querystring: AttendanceQuery, response: { 200: AttendanceList } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId } = request.params;
      await requireStaff(q, gymId, ALL_STAFF);
      const day = request.query.date ?? (await q.query<{ d: string }>("select (now() at time zone timezone)::date::text as d from core.gym where id = $1", [gymId])).rows[0]?.d;
      if (!day) throw new AppError("not_found", "That gym does not exist.");
      // Row-level security narrows this to assigned members for a trainer.
      const result = await q.query<{ id: string; member_id: string; full_name: string; member_number: string | null; d: string; checked_in_at: Date; source: "qr" | "manual"; voided: boolean; void_reason: string | null }>(
        `select a.id, a.member_id, m.full_name, m.member_number, a.attendance_date::text as d, a.checked_in_at, a.source, (a.voided_at is not null) as voided, a.void_reason
           from core.attendance a join core.member_membership m on m.gym_id = a.gym_id and m.id = a.member_id
          where a.gym_id = $1 and a.attendance_date = $2 and ($3::boolean or a.voided_at is null)
          order by a.checked_in_at desc limit 500`,
        [gymId, day, request.query.includeVoided],
      );
      return {
        date: day,
        items: result.rows.map((r) => ({ id: r.id, memberId: r.member_id, fullName: r.full_name, memberNumber: r.member_number, date: r.d, checkedInAt: r.checked_in_at.toISOString(), source: r.source, voided: r.voided, voidReason: r.void_reason })),
      };
    }),
  );

  typed.post("/gyms/:gymId/attendance/:attendanceId/void", { ...auth, schema: { params: AttendanceParams, body: VoidAttendanceRequest, response: { 204: z.null() } } }, async (request, reply) => {
    await db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId, attendanceId } = request.params;
      await requireStaff(q, gymId, MANAGERS);
      const result = await q.query("update core.attendance set voided_at = now(), voided_by = app.actor_id(), void_reason = $3 where id = $1 and gym_id = $2 and voided_at is null", [attendanceId, gymId, request.body.reason]);
      if (result.rowCount === 0) throw new AppError("not_found", "There is no such visit to cancel.");
      await audit(q, gymId, "attendance.voided", "attendance", attendanceId);
    });
    return reply.status(204).send(null);
  });

  typed.post("/gyms/:gymId/members/:memberId/qr/rotate", { ...auth, schema: { params: MemberParams, response: { 200: z.object({ keyVersion: z.number().int() }) } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId, memberId } = request.params;
      await requireStaff(q, gymId, FRONT_DESK);
      // Raising the version makes every code made with the old key useless at once (a lost phone, a removed member).
      const result = await q.query<{ qr_key_version: number }>("update core.member_membership set qr_key_version = qr_key_version + 1 where id = $1 and gym_id = $2 returning qr_key_version", [memberId, gymId]);
      const version = result.rows[0]?.qr_key_version;
      if (version === undefined) throw new AppError("not_found", "That member does not exist.");
      await audit(q, gymId, "member.qr_rotated", "member", memberId, { keyVersion: version });
      return { keyVersion: version };
    }),
  );
};
