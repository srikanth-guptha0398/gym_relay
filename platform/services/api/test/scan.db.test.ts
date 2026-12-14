import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createDb, type Db } from "../src/db.js";
import { buildWorld, type World } from "./world.js";

const apiUrl = process.env.DATABASE_URL;
const ownerUrl = process.env.OWNER_DATABASE_URL;
const enabled = Boolean(apiUrl && ownerUrl);

let owner: pg.Client;
let db: Db;
let w: World;

type Json = Record<string, unknown> | null;
const one = <T,>(rows: T[]): T => {
  const row = rows[0];
  if (row === undefined) throw new Error("expected a row");
  return row;
};
const record = (actor: string, gym: string, member: string, event = randomUUID(), source = "qr") =>
  db.withActor({ userId: actor }, async (q) => one((await q.query("select core.record_scan($1,$2,$3,$4,$5) as r", [gym, event, member, source, 123])).rows).r as Json);
const find = async (actor: string, gym: string, publicId: string) =>
  db.withActor({ userId: actor }, async (q) => one((await q.query("select core.find_member_for_scan($1,$2) as r", [gym, publicId])).rows).r as Json);
const publicId = async (member: string) => one((await owner.query("select qr_public_id from core.member_membership where id = $1", [member])).rows).qr_public_id as string;
const attendanceRows = async (member: string) => Number(one((await owner.query("select count(*) as n from core.attendance where member_id = $1 and voided_at is null", [member])).rows).n);

describe.skipIf(!enabled)("attendance scan functions (real Postgres, restricted role)", () => {
  beforeAll(async () => {
    owner = new pg.Client({ connectionString: ownerUrl as string });
    await owner.connect();
    db = createDb({ connectionString: apiUrl as string, maxConnections: 6 });
  });
  afterAll(async () => {
    await db?.close();
    await owner?.end();
  });
  beforeEach(async () => {
    w = await buildWorld(owner);
  });

  describe("finding the member for a scanned code", () => {
    it("lets every staff role look a member up, including a trainer who is not assigned to them", async () => {
      const id = await publicId(w.members.A1);
      for (const user of [w.users.ownerA, w.users.adminA, w.users.receptionA, w.users.trainerA1, w.users.trainerA2]) {
        expect(await find(user, w.gymA, id), user).toMatchObject({ memberId: w.members.A1, fullName: "Asha Member", status: "active", keyVersion: 1 });
      }
    });
    it("tells a non-staff person, and staff of another gym, nothing", async () => {
      const id = await publicId(w.members.A1);
      expect(await find(w.users.memberA1, w.gymA, id)).toBeNull();
      expect(await find(w.users.stranger, w.gymA, id)).toBeNull();
      expect(await find(w.users.ownerB, w.gymA, id)).toBeNull();
    });
    it("does not find a member through a different gym's scanner (foreign QR looks unknown)", async () => {
      const idOfB = await publicId(w.members.B1);
      expect(await find(w.users.ownerA, w.gymA, idOfB)).toBeNull();
      expect(await find(w.users.ownerA, w.gymB, idOfB)).toBeNull();
    });
    it("answers an unknown code and a malformed-but-valid uuid the same way", async () => {
      expect(await find(w.users.ownerA, w.gymA, randomUUID())).toBeNull();
    });
  });

  describe("recording a scan", () => {
    it("credits the first scan of the day and recognises the second", async () => {
      expect(await record(w.users.receptionA, w.gymA, w.members.A1)).toMatchObject({ outcome: "credited", memberId: w.members.A1 });
      expect(await record(w.users.trainerA2, w.gymA, w.members.A1)).toMatchObject({ outcome: "already_credited" });
      expect(await attendanceRows(w.members.A1)).toBe(1);
    });
    it("works for a trainer who is not assigned to the member", async () => {
      expect(await record(w.users.trainerA2, w.gymA, w.members.A1)).toMatchObject({ outcome: "credited" });
    });
    it("returns the original answer when the same scan is retried", async () => {
      const event = randomUUID();
      const first = await record(w.users.receptionA, w.gymA, w.members.A1, event);
      const retry = await record(w.users.receptionA, w.gymA, w.members.A1, event);
      expect(first).toMatchObject({ outcome: "credited" });
      expect(retry).toMatchObject({ outcome: "credited", replayed: true });
      expect(await attendanceRows(w.members.A1)).toBe(1);
      expect(Number(one((await owner.query("select count(*) as n from core.scan_event where event_id = $1", [event])).rows).n)).toBe(1);
    });
    it("refuses an event id that another staff member already used", async () => {
      const event = randomUUID();
      await record(w.users.receptionA, w.gymA, w.members.A1, event);
      expect(await record(w.users.ownerA, w.gymA, w.members.A1, event)).toMatchObject({ outcome: "forbidden" });
    });
    it("refuses people who are not staff of that gym", async () => {
      expect(await record(w.users.memberA1, w.gymA, w.members.A1)).toMatchObject({ outcome: "forbidden" });
      expect(await record(w.users.ownerB, w.gymA, w.members.A1)).toMatchObject({ outcome: "forbidden" });
      expect(await record(w.users.stranger, w.gymA, w.members.A1)).toMatchObject({ outcome: "forbidden" });
      expect(await record(w.users.ownerA, w.gymB, w.members.B1)).toMatchObject({ outcome: "forbidden" });
      expect(await attendanceRows(w.members.A1)).toBe(0);
    });
    it("refuses a member of another gym even for staff of this gym", async () => {
      expect(await record(w.users.ownerA, w.gymA, w.members.B1)).toMatchObject({ outcome: "rejected", reason: "unknown_member" });
    });
    it("rejects members who are not active, or outside their dates, and says why", async () => {
      await owner.query("update core.member_membership set status = 'paused' where id = $1", [w.members.A1]);
      await owner.query("update core.member_membership set end_date = current_date - 3650 where id = $1", [w.members.A2]);
      await owner.query("update core.member_membership set start_date = current_date + 3650 where id = $1", [w.members.A3]);
      for (const member of [w.members.A1, w.members.A2, w.members.A3]) {
        expect(await record(w.users.receptionA, w.gymA, member), member).toMatchObject({ outcome: "rejected", reason: "not_active" });
        expect(await attendanceRows(member)).toBe(0);
      }
    });
    it("rejects scans for a suspended gym", async () => {
      await owner.query("update core.gym set status = 'suspended' where id = $1", [w.gymA]);
      expect(await record(w.users.receptionA, w.gymA, w.members.A1)).toMatchObject({ outcome: "rejected", reason: "not_active" });
    });
    it("rejects a source other than qr or manual", async () => {
      expect(await record(w.users.receptionA, w.gymA, w.members.A1, randomUUID(), "telepathy")).toMatchObject({ outcome: "forbidden" });
    });
    it("takes the day from the gym's own time zone, not the caller's or the server's", async () => {
      for (const tz of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
        await owner.query("update core.gym set timezone = $2 where id = $1", [w.gymA, tz]);
        await owner.query("delete from core.attendance where gym_id = $1", [w.gymA]);
        const expected = one((await owner.query("select (now() at time zone $1)::text::date::text as d", [tz])).rows).d as string;
        const result = await record(w.users.receptionA, w.gymA, w.members.A1);
        expect(result).toMatchObject({ outcome: "credited" });
        expect(String(result?.date)).toBe(expected);
        const stored = one((await owner.query("select attendance_date::text as d from core.attendance where gym_id = $1", [w.gymA])).rows).d as string;
        expect(stored).toBe(expected);
      }
    });
    it("credits again after an owner or admin voids the day", async () => {
      await record(w.users.receptionA, w.gymA, w.members.A1);
      await db.withActor({ userId: w.users.adminA }, (q) => q.query("update core.attendance set voided_at = now(), voided_by = $1, void_reason = 'scanned by mistake' where member_id = $2", [w.users.adminA, w.members.A1]));
      expect(await record(w.users.receptionA, w.gymA, w.members.A1)).toMatchObject({ outcome: "credited" });
    });
    it("keeps a manual check-in distinct from a scan", async () => {
      await record(w.users.receptionA, w.gymA, w.members.A2, randomUUID(), "manual");
      expect(one((await owner.query("select source from core.attendance where member_id = $1", [w.members.A2])).rows).source).toBe("manual");
    });
    it("stores no scanned payload or key: only ids, outcome, reason and window", async () => {
      const columns = (await owner.query("select column_name from information_schema.columns where table_schema = 'core' and table_name = 'scan_event'")).rows.map((r) => r.column_name as string);
      expect(columns.sort()).toEqual(["code_window", "created_at", "event_id", "gym_id", "id", "member_id", "reason", "result", "scanner_user_id"]);
    });
  });

  describe("under load", () => {
    it("credits exactly once when many different scans arrive at once", async () => {
      const results = await Promise.all(Array.from({ length: 12 }, () => record(w.users.receptionA, w.gymA, w.members.A1)));
      expect(results.filter((r) => r?.outcome === "credited")).toHaveLength(1);
      expect(results.filter((r) => r?.outcome === "already_credited")).toHaveLength(11);
      expect(await attendanceRows(w.members.A1)).toBe(1);
    });
    it("records one event when the same scan is retried at the same moment", async () => {
      const event = randomUUID();
      const results = await Promise.all(Array.from({ length: 10 }, () => record(w.users.receptionA, w.gymA, w.members.A1, event)));
      expect(new Set(results.map((r) => r?.outcome))).toEqual(new Set(["credited"]));
      expect(Number(one((await owner.query("select count(*) as n from core.scan_event where event_id = $1", [event])).rows).n)).toBe(1);
      expect(await attendanceRows(w.members.A1)).toBe(1);
    });
  });
});
