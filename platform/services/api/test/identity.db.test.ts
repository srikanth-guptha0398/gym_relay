import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db, type Queryable } from "../src/db.js";
import { buildWorld, sha256, type World } from "./world.js";

const apiUrl = process.env.DATABASE_URL;
const ownerUrl = process.env.OWNER_DATABASE_URL;
const enabled = Boolean(apiUrl && ownerUrl);

let owner: pg.Client;
let db: Db;
let w: World;

const as = <T>(userId: string, work: (q: Queryable) => Promise<T>) => db.withActor({ userId }, work);
const count = async (userId: string, sql: string, values: unknown[] = []) =>
  as(userId, async (q) => Number((await q.query(`select count(*) as n from (${sql}) t`, values)).rows[0]?.n));
const one = <T,>(rows: T[]): T => {
  const row = rows[0];
  if (row === undefined) throw new Error("expected a row");
  return row;
};
const ids = async (userId: string, sql: string) => as(userId, async (q) => (await q.query(sql)).rows.map((r) => r.id as string).sort());

describe.skipIf(!enabled)("identity and tenancy rules (real Postgres, restricted role)", () => {
  beforeAll(async () => {
    owner = new pg.Client({ connectionString: ownerUrl as string });
    await owner.connect();
    db = createDb({ connectionString: apiUrl as string, maxConnections: 4 });
  });
  afterAll(async () => {
    await db?.close();
    await owner?.end();
  });
  beforeEach(async () => {
    w = await buildWorld(owner);
  });

  describe("who sees which gym", () => {
    it("shows staff and members their own gyms only", async () => {
      expect(await ids(w.users.ownerA, "select id from core.gym")).toEqual([w.gymA]);
      expect(await ids(w.users.ownerB, "select id from core.gym")).toEqual([w.gymB]);
      expect(await ids(w.users.memberA1, "select id from core.gym")).toEqual([w.gymA]);
      expect(await ids(w.users.both, "select id from core.gym")).toEqual([w.gymA, w.gymB].sort());
    });
    it("shows a person with no membership nothing, in every table", async () => {
      for (const table of ["gym", "gym_theme", "staff_membership", "member_membership", "trainer_assignment", "invitation", "attendance", "scan_event", "audit_event"]) {
        expect(await count(w.users.stranger, `select 1 from core.${table}`), table).toBe(0);
      }
    });
    it("keeps a person's contexts separate: member in one gym, admin in another", async () => {
      const staffRoles = await as(w.users.both, async (q) => (await q.query("select gym_id, role from core.staff_membership where user_id = app.actor_id()")).rows);
      expect(staffRoles).toEqual([{ gym_id: w.gymB, role: "admin" }]);
      expect(await ids(w.users.both, "select id from core.member_membership")).toEqual([w.members.A3, w.members.B1].sort());
    });
  });

  describe("who sees which member", () => {
    it("owner, admin and reception see the whole gym and nothing of other gyms", async () => {
      const everyone = [w.members.A1, w.members.A2, w.members.A3].sort();
      for (const user of [w.users.ownerA, w.users.adminA, w.users.receptionA]) expect(await ids(user, "select id from core.member_membership")).toEqual(everyone);
    });
    it("a trainer sees assigned members only", async () => {
      expect(await ids(w.users.trainerA1, "select id from core.member_membership")).toEqual([w.members.A1]);
      expect(await ids(w.users.trainerA2, "select id from core.member_membership")).toEqual([]);
    });
    it("a member sees only themselves", async () => {
      expect(await ids(w.users.memberA1, "select id from core.member_membership")).toEqual([w.members.A1]);
    });
    it("a removed staff member loses access on the very next request", async () => {
      expect(await count(w.users.trainerA1, "select 1 from core.member_membership")).toBe(1);
      await as(w.users.ownerA, (q) => q.query("update core.staff_membership set status = 'removed' where id = $1", [w.staff.trainerA1]));
      expect(await count(w.users.trainerA1, "select 1 from core.member_membership")).toBe(0);
      expect(await count(w.users.trainerA1, "select 1 from core.gym")).toBe(0);
    });
  });

  describe("forged gym ids and cross-gym writes", () => {
    it("rejects creating a member in another gym", async () => {
      await expect(as(w.users.ownerA, (q) => q.query("insert into core.member_membership (gym_id, full_name) values ($1, 'Intruder')", [w.gymB]))).rejects.toMatchObject({ code: "42501" });
    });
    it("cannot see or change another gym's rows (updates affect nothing)", async () => {
      const result = await as(w.users.ownerA, (q) => q.query("update core.member_membership set full_name = 'Hacked' where id = $1", [w.members.B1]));
      expect(result.rowCount).toBe(0);
      expect(one((await owner.query("select full_name from core.member_membership where id = $1", [w.members.B1])).rows).full_name).toBe("Bela Member");
    });
    it("cannot move one of its own rows into another gym", async () => {
      await expect(as(w.users.ownerA, (q) => q.query("update core.member_membership set gym_id = $1 where id = $2", [w.gymB, w.members.A2]))).rejects.toMatchObject({ code: "42501" });
    });
    it("rejects linking a trainer of one gym to a member of another (composite keys)", async () => {
      await expect(as(w.users.ownerA, (q) => q.query("insert into core.trainer_assignment (gym_id, member_id, staff_id) values ($1,$2,$3)", [w.gymA, w.members.B1, w.staff.trainerA2]))).rejects.toMatchObject({ code: "23503" });
    });
    it("rejects an attendance row for a member of another gym", async () => {
      await expect(as(w.users.receptionA, (q) => q.query("insert into core.attendance (gym_id, member_id, attendance_date, checked_in_by, source) values ($1,$2,current_date,$3,'manual')", [w.gymA, w.members.B1, w.users.receptionA]))).rejects.toMatchObject({ code: "23503" });
    });
  });

  describe("role escalation", () => {
    const addStaff = (user: string, role: string) =>
      as(user, (q) => q.query("insert into core.staff_membership (gym_id, user_id, role) values ($1, $2, $3)", [w.gymA, randomUUID(), role]));
    it("an admin cannot create an owner but can create other roles", async () => {
      await expect(addStaff(w.users.adminA, "owner")).rejects.toMatchObject({ code: "42501" });
      await expect(addStaff(w.users.adminA, "trainer")).resolves.toBeDefined();
    });
    it("an owner can create an owner", async () => {
      await expect(addStaff(w.users.ownerA, "owner")).resolves.toBeDefined();
    });
    it("trainers and reception cannot create staff", async () => {
      await expect(addStaff(w.users.trainerA1, "trainer")).rejects.toMatchObject({ code: "42501" });
      await expect(addStaff(w.users.receptionA, "reception")).rejects.toMatchObject({ code: "42501" });
    });
    it("an admin cannot change an owner, or promote anyone to owner", async () => {
      const onOwner = await as(w.users.adminA, (q) => q.query("update core.staff_membership set status = 'removed' where id = $1", [w.staff.ownerA]));
      expect(onOwner.rowCount).toBe(0);
      await expect(as(w.users.adminA, (q) => q.query("update core.staff_membership set role = 'owner' where id = $1", [w.staff.trainerA1]))).rejects.toMatchObject({ code: "42501" });
    });
    it("nobody can change their own role through the API role's column grants beyond role and status", async () => {
      await expect(as(w.users.ownerA, (q) => q.query("update core.staff_membership set gym_id = $1 where id = $2", [w.gymB, w.staff.trainerA1]))).rejects.toMatchObject({ code: "42501" });
    });
  });

  describe("invitations", () => {
    const invite = (user: string, kind: "staff" | "member", fields: { role?: string; member?: string } = {}) =>
      as(user, (q) =>
        q.query(
          "insert into core.invitation (gym_id, kind, email, staff_role, member_id, token_hash, expires_at, created_by) values ($1,$2,$3,$4,$5,$6, now() + interval '7 days', $7)",
          [w.gymA, kind, `${randomUUID()}@example.test`, fields.role ?? null, fields.member ?? null, sha256(randomUUID()), user],
        ),
      );
    it("reception can invite members, not staff", async () => {
      await expect(invite(w.users.receptionA, "member", { member: w.members.A2 })).resolves.toBeDefined();
      await expect(invite(w.users.receptionA, "staff", { role: "trainer" })).rejects.toMatchObject({ code: "42501" });
    });
    it("an admin cannot invite an owner but can invite a trainer", async () => {
      await expect(invite(w.users.adminA, "staff", { role: "owner" })).rejects.toMatchObject({ code: "42501" });
      await expect(invite(w.users.adminA, "staff", { role: "trainer" })).resolves.toBeDefined();
    });
    it("trainers cannot invite anyone", async () => {
      await expect(invite(w.users.trainerA1, "member", { member: w.members.A1 })).rejects.toMatchObject({ code: "42501" });
    });
    it("reception sees member invitations only; trainers see none", async () => {
      await invite(w.users.ownerA, "staff", { role: "trainer" });
      await invite(w.users.ownerA, "member", { member: w.members.A2 });
      expect(await count(w.users.receptionA, "select 1 from core.invitation")).toBe(1);
      expect(await count(w.users.adminA, "select 1 from core.invitation")).toBe(2);
      expect(await count(w.users.trainerA1, "select 1 from core.invitation")).toBe(0);
    });
    it("allows one pending invitation per address and kind", async () => {
      const email = "twice@example.test";
      const insert = () =>
        as(w.users.ownerA, (q) => q.query("insert into core.invitation (gym_id, kind, email, staff_role, token_hash, expires_at) values ($1,'staff',$2,'trainer',$3, now() + interval '1 day')", [w.gymA, email, sha256(randomUUID())]));
      await insert();
      await expect(insert()).rejects.toMatchObject({ code: "23505" });
    });
  });

  describe("accepting an invitation (security-definer path)", () => {
    const makeInvite = async (kind: "staff" | "member", email: string, fields: { role?: string; member?: string; gym?: string; expires?: string } = {}) => {
      const token = randomUUID() + randomUUID();
      await owner.query(
        "insert into core.invitation (gym_id, kind, email, staff_role, member_id, token_hash, expires_at) values ($1,$2,$3,$4,$5,$6, now() + $7::interval)",
        [fields.gym ?? w.gymA, kind, email, fields.role ?? null, fields.member ?? null, sha256(token), fields.expires ?? "7 days"],
      );
      return token;
    };
    const accept = (token: string, user: string, email: string, name = "New Person") =>
      db.withoutActor(async (q) => (await q.query("select core.accept_invitation($1, $2, $3, $4) as r", [sha256(token), user, email, name])).rows[0]?.r as Record<string, string>);

    it("creates a staff membership once, and a replay is refused", async () => {
      const token = await makeInvite("staff", "coach@example.test", { role: "trainer" });
      const user = randomUUID();
      expect((await accept(token, user, "coach@example.test")).outcome).toBe("accepted");
      expect((await owner.query("select role, status from core.staff_membership where user_id = $1", [user])).rows).toEqual([{ role: "trainer", status: "active" }]);
      expect((await accept(token, user, "coach@example.test")).outcome).toBe("unusable");
      expect(one((await owner.query("select count(*)::int as n from core.staff_membership where user_id = $1", [user])).rows).n).toBe(1);
    });
    it("binds a member invitation to the account and activates the member", async () => {
      const token = await makeInvite("member", "wendy@example.test", { member: w.members.A2 });
      const user = randomUUID();
      const result = await accept(token, user, "WENDY@example.test");
      expect(result).toMatchObject({ outcome: "accepted", kind: "member", membershipId: w.members.A2 });
      expect(one((await owner.query("select user_id, status from core.member_membership where id = $1", [w.members.A2])).rows)).toEqual({ user_id: user, status: "active" });
    });
    it("refuses the wrong email and leaves the invitation usable", async () => {
      const token = await makeInvite("staff", "right@example.test", { role: "reception" });
      expect((await accept(token, randomUUID(), "wrong@example.test")).outcome).toBe("email_mismatch");
      expect((await accept(token, randomUUID(), "right@example.test")).outcome).toBe("accepted");
    });
    it("refuses an expired invitation and marks it expired", async () => {
      const token = await makeInvite("staff", "late@example.test", { role: "trainer", expires: "-1 hour" });
      expect((await accept(token, randomUUID(), "late@example.test")).outcome).toBe("expired");
      expect(one((await owner.query("select status from core.invitation where token_hash = $1", [sha256(token)])).rows).status).toBe("expired");
    });
    it("gives an unknown token the same kind of answer as any bad one", async () => {
      expect((await accept("not-a-real-token", randomUUID(), "x@example.test")).outcome).toBe("invalid");
    });
    it("refuses to bind a member record that already belongs to someone else", async () => {
      const token = await makeInvite("member", "asha2@example.test", { member: w.members.A1 });
      expect((await accept(token, randomUUID(), "asha2@example.test")).outcome).toBe("member_conflict");
      expect(one((await owner.query("select user_id from core.member_membership where id = $1", [w.members.A1])).rows).user_id).toBe(w.users.memberA1);
    });
    it("lets an existing account accept an invitation from another gym, keeping both contexts", async () => {
      const token = await makeInvite("staff", "both@example.test", { role: "trainer", gym: w.gymB });
      // `both` is already admin in gym B and a member of gym A; use a trainer invitation into gym A instead.
      const second = await makeInvite("staff", "both@example.test", { role: "trainer", gym: w.gymA });
      expect((await accept(second, w.users.both, "both@example.test")).outcome).toBe("accepted");
      expect((await owner.query("select gym_id, role from core.staff_membership where user_id = $1 order by role", [w.users.both])).rows.length).toBe(2);
      expect(token).toBeTruthy();
    });
    it("only one of many simultaneous accepts succeeds", async () => {
      const token = await makeInvite("staff", "race@example.test", { role: "trainer" });
      const results = await Promise.all(Array.from({ length: 8 }, () => accept(token, randomUUID(), "race@example.test")));
      expect(results.filter((r) => r.outcome === "accepted")).toHaveLength(1);
      expect(one((await owner.query("select count(*)::int as n from core.staff_membership where gym_id = $1 and user_id in (select accepted_user_id from core.invitation where token_hash = $2)", [w.gymA, sha256(token)])).rows).n).toBe(1);
    });
    it("shows an invitation holder only the gym's name and colour, and the state", async () => {
      const token = await makeInvite("staff", "look@example.test", { role: "trainer" });
      const look = await db.withoutActor(async (q) => one((await q.query("select core.lookup_invitation($1) as r", [sha256(token)])).rows).r);
      expect(look).toMatchObject({ status: "pending", kind: "staff", gymName: "Iron Works", primaryColor: "#4FD1C5", email: "look@example.test" });
      const none = await db.withoutActor(async (q) => one((await q.query("select core.lookup_invitation($1) as r", [sha256("nope")])).rows).r);
      expect(none).toBeNull();
    });
    it("is not callable as a general data reader: a signed-in actor still sees no invitations directly", async () => {
      await makeInvite("staff", "hidden@example.test", { role: "trainer" });
      expect(await count(w.users.stranger, "select 1 from core.invitation")).toBe(0);
    });
  });

  describe("attendance and audit", () => {
    const checkIn = (user: string, member: string, day = "current_date") =>
      as(user, (q) => q.query(`insert into core.attendance (gym_id, member_id, attendance_date, checked_in_by, source) values ($1,$2,${day},$3,'qr') returning id`, [w.gymA, member, user]));
    it("credits one visit per member per day at the database level", async () => {
      await checkIn(w.users.receptionA, w.members.A1);
      await expect(checkIn(w.users.receptionA, w.members.A1)).rejects.toMatchObject({ code: "23505" });
      await expect(checkIn(w.users.receptionA, w.members.A1, "current_date + 1")).resolves.toBeDefined();
    });
    it("cannot be recorded in someone else's name or by a non-staff person", async () => {
      await expect(as(w.users.receptionA, (q) => q.query("insert into core.attendance (gym_id, member_id, attendance_date, checked_in_by, source) values ($1,$2,current_date,$3,'qr')", [w.gymA, w.members.A1, w.users.ownerA]))).rejects.toMatchObject({ code: "42501" });
      await expect(checkIn(w.users.memberA1, w.members.A1)).rejects.toMatchObject({ code: "42501" });
    });
    it("only owner or admin may void, a void needs a reason, and the day can then be credited again", async () => {
      const id = one((await checkIn(w.users.receptionA, w.members.A1)).rows).id;
      const byTrainer = await as(w.users.trainerA1, (q) => q.query("update core.attendance set voided_at = now(), voided_by = $2, void_reason = 'x' where id = $1", [id, w.users.trainerA1]));
      expect(byTrainer.rowCount).toBe(0);
      await expect(as(w.users.adminA, (q) => q.query("update core.attendance set voided_at = now(), voided_by = $2 where id = $1", [id, w.users.adminA]))).rejects.toMatchObject({ code: "23514" });
      await as(w.users.adminA, (q) => q.query("update core.attendance set voided_at = now(), voided_by = $2, void_reason = 'scanned by mistake' where id = $1", [id, w.users.adminA]));
      await expect(checkIn(w.users.receptionA, w.members.A1)).resolves.toBeDefined();
    });
    it("lets each role read the attendance it should: members their own, trainers assigned, reception all", async () => {
      await checkIn(w.users.receptionA, w.members.A1);
      await checkIn(w.users.receptionA, w.members.A2);
      expect(await count(w.users.memberA1, "select 1 from core.attendance")).toBe(1);
      expect(await count(w.users.trainerA1, "select 1 from core.attendance")).toBe(1);
      expect(await count(w.users.trainerA2, "select 1 from core.attendance")).toBe(0);
      expect(await count(w.users.receptionA, "select 1 from core.attendance")).toBe(2);
      expect(await count(w.users.ownerB, "select 1 from core.attendance")).toBe(0);
    });
    it("recognises a retried scan by its event id", async () => {
      const event = randomUUID();
      const insert = () => as(w.users.receptionA, (q) => q.query("insert into core.scan_event (gym_id, event_id, scanner_user_id, result) values ($1,$2,$3,'credited')", [w.gymA, event, w.users.receptionA]));
      await insert();
      await expect(insert()).rejects.toMatchObject({ code: "23505" });
      await expect(as(w.users.receptionA, (q) => q.query("insert into core.scan_event (gym_id, event_id, scanner_user_id, result) values ($1,$2,$3,'credited')", [w.gymA, randomUUID(), w.users.ownerA]))).rejects.toMatchObject({ code: "42501" });
    });
    it("audit events are append-only and only readable by owner and admin", async () => {
      await as(w.users.receptionA, (q) => q.query("insert into core.audit_event (gym_id, actor_user_id, action) values ($1,$2,'member.created')", [w.gymA, w.users.receptionA]));
      await expect(as(w.users.receptionA, (q) => q.query("insert into core.audit_event (gym_id, actor_user_id, action) values ($1,$2,'x')", [w.gymA, w.users.ownerA]))).rejects.toMatchObject({ code: "42501" });
      await expect(as(w.users.ownerA, (q) => q.query("update core.audit_event set action = 'changed'"))).rejects.toMatchObject({ code: "42501" });
      await expect(as(w.users.ownerA, (q) => q.query("delete from core.audit_event"))).rejects.toMatchObject({ code: "42501" });
      expect(await count(w.users.receptionA, "select 1 from core.audit_event")).toBe(0);
      expect(await count(w.users.ownerA, "select 1 from core.audit_event")).toBe(1);
      expect(await count(w.users.ownerB, "select 1 from core.audit_event")).toBe(0);
    });
  });

  describe("profiles, branding and input rules", () => {
    it("lets staff read co-staff names, but a member cannot read other people's profiles", async () => {
      expect(await count(w.users.receptionA, "select 1 from core.user_profile")).toBeGreaterThanOrEqual(5);
      expect(await count(w.users.memberA1, "select 1 from core.user_profile")).toBe(1);
      const update = await as(w.users.memberA1, (q) => q.query("update core.user_profile set display_name = 'Renamed' where user_id = $1", [w.users.ownerA]));
      expect(update.rowCount).toBe(0);
    });
    it("lets owner and admin change the brand colour; others cannot", async () => {
      const set = (user: string) => as(user, (q) => q.query("update core.gym_theme set primary_color = '#112233' where gym_id = $1", [w.gymA]));
      expect((await set(w.users.adminA)).rowCount).toBe(1);
      expect((await set(w.users.trainerA1)).rowCount).toBe(0);
      expect((await set(w.users.memberA1)).rowCount).toBe(0);
      await expect(as(w.users.ownerA, (q) => q.query("update core.gym_theme set primary_color = 'red' where gym_id = $1", [w.gymA]))).rejects.toMatchObject({ code: "23514" });
    });
    it("checks the time zone, addresses and dates", async () => {
      await expect(as(w.users.ownerA, (q) => q.query("update core.gym set timezone = 'Mars/Olympus' where id = $1", [w.gymA]))).rejects.toMatchObject({ code: "23514" });
      await expect(as(w.users.ownerA, (q) => q.query("update core.gym set timezone = 'Europe/London' where id = $1", [w.gymA]))).resolves.toBeDefined();
      await expect(as(w.users.receptionA, (q) => q.query("insert into core.member_membership (gym_id, full_name, email) values ($1,'X','UPPER@example.test')", [w.gymA]))).rejects.toMatchObject({ code: "23514" });
      await expect(as(w.users.receptionA, (q) => q.query("insert into core.member_membership (gym_id, full_name, email) values ($1,'X','not-an-email')", [w.gymA]))).rejects.toMatchObject({ code: "23514" });
      await expect(as(w.users.receptionA, (q) => q.query("insert into core.member_membership (gym_id, full_name, start_date, end_date) values ($1,'X','2026-02-01','2026-01-01')", [w.gymA]))).rejects.toMatchObject({ code: "23514" });
    });
    it("keeps member email and number unique within a gym but not across gyms", async () => {
      await expect(as(w.users.receptionA, (q) => q.query("insert into core.member_membership (gym_id, full_name, email) values ($1,'Dup','asha@example.test')", [w.gymA]))).rejects.toMatchObject({ code: "23505" });
      await expect(as(w.users.ownerB, (q) => q.query("insert into core.member_membership (gym_id, full_name, email) values ($1,'Same email elsewhere','asha@example.test')", [w.gymB]))).resolves.toBeDefined();
    });
    it("does not let the API role write the QR identifiers directly", async () => {
      await expect(as(w.users.receptionA, (q) => q.query("update core.member_membership set qr_public_id = gen_random_uuid() where id = $1", [w.members.A1]))).rejects.toMatchObject({ code: "42501" });
    });
  });
});
