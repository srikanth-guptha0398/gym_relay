import {
  AcceptExistingRequest,
  AcceptInvitationRequest,
  AcceptResponse,
  InvitationList,
  InvitationLookup,
  InvitationSummary,
  LookupQuery,
} from "@gymrelay/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { audit } from "../audit.js";
import type { GoTrue } from "../auth/gotrue.js";
import type { Db } from "../db.js";
import { AppError } from "../errors.js";
import { requireStaff } from "../gym/access.js";
import { issueInvitation, sendInvitation } from "../invitations/service.js";
import { hashInviteToken } from "../invitations/tokens.js";
import type { Mailer } from "../mail/mailer.js";
import { summaryOf } from "./staff.js";

const GymParams = z.object({ gymId: z.uuid() });
const InvitationParams = z.object({ gymId: z.uuid(), invitationId: z.uuid() });
const ListQuery = z.object({ status: z.enum(["pending", "accepted", "revoked", "expired", "all"]).default("pending") });
const Resent = z.object({ invitation: InvitationSummary, emailSent: z.boolean() });

interface InvitationRow {
  id: string;
  kind: "staff" | "member";
  email: string;
  staff_role: InvitationSummary["staffRole"];
  member_id: string | null;
  status: "pending" | "accepted" | "revoked" | "expired";
  expires_at: Date;
  last_sent_at: Date | null;
  send_count: number;
}

const toSummary = (r: InvitationRow): InvitationSummary => ({
  id: r.id,
  kind: r.kind,
  email: r.email,
  staffRole: r.staff_role,
  memberId: r.member_id,
  // A pending invitation past its date is shown as expired without waiting for anyone to try it.
  status: r.status === "pending" && r.expires_at.getTime() <= Date.now() ? "expired" : r.status,
  expiresAt: r.expires_at.toISOString(),
  lastSentAt: r.last_sent_at ? r.last_sent_at.toISOString() : null,
  sendCount: r.send_count,
});

interface AcceptOutcome {
  outcome: "accepted" | "invalid" | "unusable" | "expired" | "email_mismatch" | "member_conflict";
  gymId?: string;
  kind?: "staff" | "member";
}

const REFUSALS: Record<string, string> = {
  invalid: "This invitation link is not valid.",
  unusable: "This invitation has already been used or was cancelled.",
  expired: "This invitation has expired. Ask the gym to send a new one.",
  email_mismatch: "This invitation was sent to a different email address.",
  member_conflict: "This membership is already linked to another account. Ask the gym for help.",
};

export interface InvitationRouteDeps {
  db: Db;
  gotrue: GoTrue;
  mailer: Mailer;
  publicAppUrl: string;
}

export const invitationRoutes: FastifyPluginAsync<InvitationRouteDeps> = async (app, { db, gotrue, mailer, publicAppUrl }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const auth = { preHandler: app.authenticate };
  const actorId = (request: { identity: { userId: string } | null }): string => {
    if (!request.identity) throw new AppError("unauthenticated", "Please sign in again.");
    return request.identity.userId;
  };
  const byIp = (max: number) => ({ rateLimit: { max, timeWindow: "1 minute" } });

  // ---- managing a gym's invitations (signed in) ----------------------------------------------------------------------

  typed.get("/gyms/:gymId/invitations", { ...auth, schema: { params: GymParams, querystring: ListQuery, response: { 200: InvitationList } } }, async (request) =>
    db.withActor({ userId: actorId(request) }, async (q) => {
      await requireStaff(q, request.params.gymId, ["owner", "admin", "reception"]);
      const { status } = request.query;
      // Row-level security narrows this further: reception sees member invitations only.
      const result = await q.query<InvitationRow>(
        `select id, kind, email, staff_role, member_id, status, expires_at, last_sent_at, send_count
           from core.invitation
          where gym_id = $1 and ($2::text = 'all' or status = $2 or ($2::text = 'expired' and status = 'pending' and expires_at <= now()))
          order by created_at desc limit 200`,
        [request.params.gymId, status],
      );
      const items = result.rows.map(toSummary).filter((i) => status === "all" || (status === "pending" ? i.status === "pending" : i.status === status));
      return { items };
    }),
  );

  typed.post("/gyms/:gymId/invitations/:invitationId/resend", { ...auth, schema: { params: InvitationParams, response: { 200: Resent } } }, async (request) => {
    const userId = actorId(request);
    const { gymId, invitationId } = request.params;
    const issued = await db.withActor({ userId }, async (q) => {
      await requireStaff(q, gymId, ["owner", "admin", "reception"]);
      const found = await q.query<{ kind: "staff" | "member"; email: string; staff_role: InvitationSummary["staffRole"]; member_id: string | null; status: string }>(
        "select kind, email, staff_role, member_id, status from core.invitation where id = $1 and gym_id = $2 for update",
        [invitationId, gymId],
      );
      const row = found.rows[0];
      if (!row) throw new AppError("not_found", "That invitation does not exist.");
      if (row.status === "accepted") throw new AppError("conflict", "This invitation was already accepted.");
      if (row.status === "revoked") throw new AppError("conflict", "This invitation was cancelled. Create a new one.");
      // An expired one is renewed: the row is revived as pending with a fresh link.
      if (row.status === "expired") await q.query("update core.invitation set status = 'pending' where id = $1", [invitationId]);
      return issueInvitation(q, { gymId, kind: row.kind, email: row.email, staffRole: row.staff_role, memberId: row.member_id });
    });
    const emailSent = await sendInvitation({ db, mailer, publicAppUrl, actorUserId: userId, log: request.log }, issued);
    return { invitation: summaryOf(issued, issued.kind, null), emailSent };
  });

  typed.post("/gyms/:gymId/invitations/:invitationId/revoke", { ...auth, schema: { params: InvitationParams, response: { 204: z.null() } } }, async (request, reply) => {
    await db.withActor({ userId: actorId(request) }, async (q) => {
      const { gymId, invitationId } = request.params;
      await requireStaff(q, gymId, ["owner", "admin", "reception"]);
      const result = await q.query("update core.invitation set status = 'revoked' where id = $1 and gym_id = $2 and status = 'pending'", [invitationId, gymId]);
      if (result.rowCount === 0) throw new AppError("not_found", "There is no pending invitation like that.");
      await audit(q, gymId, "invitation.revoked", "invitation", invitationId);
    });
    return reply.status(204).send(null);
  });

  // ---- what the holder of a link does (public, strictly rate limited) -----------------------------------------------

  typed.get("/invitations/lookup", { schema: { querystring: LookupQuery, response: { 200: InvitationLookup } }, config: byIp(30) }, async (request) => {
    const found = await db.withoutActor(async (q) => (await q.query<{ r: InvitationLookup | null }>("select core.lookup_invitation($1) as r", [hashInviteToken(request.query.token)])).rows[0]?.r ?? null);
    // Unknown and used-up links get the same plain answer; the token is 256 random bits, so there is nothing to enumerate.
    if (!found) throw new AppError("not_found", "This invitation link is not valid.");
    return found;
  });

  typed.post("/invitations/accept", { schema: { body: AcceptInvitationRequest, response: { 200: AcceptResponse } }, config: byIp(10) }, async (request) => {
    const { token, password, displayName } = request.body;
    const hash = hashInviteToken(token);
    const look = await db.withoutActor(async (q) => (await q.query<{ r: InvitationLookup | null }>("select core.lookup_invitation($1) as r", [hash])).rows[0]?.r ?? null);
    if (!look) throw new AppError("not_found", REFUSALS.invalid ?? "");
    if (look.status !== "pending") throw new AppError("conflict", look.status === "expired" ? (REFUSALS.expired ?? "") : (REFUSALS.unusable ?? ""));

    // The invitation was emailed to this address, so holding the link proves control of it: create the account confirmed.
    const created = await gotrue.adminCreateUser(look.email, password);
    if (created === "exists") throw new AppError("conflict", "You already have an account. Sign in, then accept the invitation.", { code: "account_exists" });

    let result: AcceptOutcome | undefined;
    try {
      result = await db.withoutActor(async (q) => (await q.query<{ r: AcceptOutcome }>("select core.accept_invitation($1, $2, $3, $4) as r", [hash, created.userId, look.email, displayName])).rows[0]?.r);
    } catch (error) {
      await gotrue.adminDeleteUser(created.userId).catch(() => undefined);
      throw error;
    }
    if (result?.outcome !== "accepted") {
      // Do not leave an account behind that no invitation led to.
      await gotrue.adminDeleteUser(created.userId).catch(() => undefined);
      throw new AppError(result?.outcome === "invalid" ? "not_found" : "conflict", REFUSALS[result?.outcome ?? "invalid"] ?? "This invitation cannot be used.");
    }
    const login = await gotrue.passwordLogin(look.email, password);
    return {
      session: login === "invalid_credentials" ? null : { accessToken: login.accessToken, refreshToken: login.refreshToken, expiresIn: login.expiresIn, expiresAt: login.expiresAt },
      gymId: result.gymId as string,
      kind: result.kind as "staff" | "member",
    };
  });

  typed.post("/invitations/accept-existing", { ...auth, schema: { body: AcceptExistingRequest, response: { 200: AcceptResponse } }, config: byIp(20) }, async (request) => {
    const identity = request.identity;
    if (!identity?.email) throw new AppError("unauthenticated", "Please sign in again.");
    const result = await db.withoutActor(async (q) => (await q.query<{ r: AcceptOutcome }>("select core.accept_invitation($1, $2, $3, null) as r", [hashInviteToken(request.body.token), identity.userId, identity.email])).rows[0]?.r);
    if (result?.outcome !== "accepted") throw new AppError(result?.outcome === "invalid" ? "not_found" : "conflict", REFUSALS[result?.outcome ?? "invalid"] ?? "This invitation cannot be used.");
    return { session: null, gymId: result.gymId as string, kind: result.kind as "staff" | "member" };
  });
};
