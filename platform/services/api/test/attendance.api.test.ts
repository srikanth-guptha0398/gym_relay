import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { deriveMemberKey, makePayload, publicIdBytes } from "../src/qr/code.js";
import { testConfig } from "./helpers.js";
import { startHarness, type Harness } from "./harness.js";

const enabled = Boolean(process.env.DATABASE_URL && process.env.OWNER_DATABASE_URL);
let h: Harness;
const NOON = Date.UTC(2026, 10, 16, 6, 30, 0); // a fixed moment, 12:00 in India
const master = Buffer.from(testConfig().QR_MASTER_KEY, "base64");

beforeAll(async () => {
  if (enabled) h = await startHarness();
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  if (enabled) {
    await h.reset();
    h.clock.ms = NOON;
  }
});

interface KeyInfo {
  memberId: string;
  publicId: string;
  keyVersion: number;
  key: string;
}
/** The member opens the app: fetch their key, then make the code for the API's current moment. */
async function memberCode(user = h.world.users.memberA1, gym = h.world.gymA, atMs = h.clock.ms): Promise<{ payload: string; info: KeyInfo }> {
  const res = await h.as(user).get(`/v1/member/qr-key?gymId=${gym}`);
  expect(res.status, "member key").toBe(200);
  const info = res.body as KeyInfo;
  const payload = makePayload(Buffer.from(info.key, "base64"), publicIdBytes(info.publicId), Math.floor(atMs / 1000 / 30));
  return { payload, info };
}
const scan = (user: string, payload: string, eventId = randomUUID(), gym = h.world.gymA) => h.as(user).post(`/v1/gyms/${gym}/attendance/scan`, { payload, eventId });
const visits = async (memberId: string) => Number((await h.owner.query("select count(*) as n from core.attendance where member_id = $1 and voided_at is null", [memberId])).rows[0].n);

describe.skipIf(!enabled)("a member's key", () => {
  it("is this member's own derived key, never cached, with the server's clock", async () => {
    const { users, members, gymA } = h.world;
    const res = await h.as(users.memberA1).get(`/v1/member/qr-key?gymId=${gymA}`);
    expect(res.status).toBe(200);
    const publicId = (await h.owner.query("select qr_public_id from core.member_membership where id = $1", [members.A1])).rows[0].qr_public_id;
    expect(res.body).toMatchObject({ gymId: gymA, memberId: members.A1, publicId, keyVersion: 1, serverTimeSeconds: Math.floor(NOON / 1000), windowSeconds: 30 });
    expect(res.body.key).toBe(deriveMemberKey(master, publicIdBytes(publicId), 1).toString("base64"));
    expect((await h.raw(users.memberA1, `/v1/member/qr-key?gymId=${gymA}`)).headers["cache-control"]).toBe("no-store");
  });

  it("is given only to an active member of that gym", async () => {
    const { users, members, gymA, gymB } = h.world;
    expect((await h.as(users.ownerA).get(`/v1/member/qr-key?gymId=${gymA}`)).status, "staff who are not members").toBe(404);
    expect((await h.as(users.stranger).get(`/v1/member/qr-key?gymId=${gymA}`)).status).toBe(404);
    expect((await h.as(users.memberA1).get(`/v1/member/qr-key?gymId=${gymB}`)).status, "member of a different gym").toBe(404);
    expect((await h.anonymous.get(`/v1/member/qr-key?gymId=${gymA}`)).status).toBe(401);
    expect((await h.as(users.memberA1).get("/v1/member/qr-key?gymId=nope")).status).toBe(400);
    await h.owner.query("update core.member_membership set status = 'paused' where id = $1", [members.A1]);
    expect((await h.as(users.memberA1).get(`/v1/member/qr-key?gymId=${gymA}`)).status).toBe(403);
    await h.owner.query("update core.member_membership set status = 'active' where id = $1", [members.A1]);
    await h.owner.query("update core.gym set status = 'suspended' where id = $1", [gymA]);
    expect((await h.as(users.memberA1).get(`/v1/member/qr-key?gymId=${gymA}`)).status).toBe(403);
  });

  it("changes when the member's key is rotated", async () => {
    const { users, members, gymA } = h.world;
    const before = (await h.as(users.memberA1).get(`/v1/member/qr-key?gymId=${gymA}`)).body;
    const rotated = await h.as(users.receptionA).post(`/v1/gyms/${gymA}/members/${members.A1}/qr/rotate`);
    expect(rotated.body).toEqual({ keyVersion: 2 });
    const after = (await h.as(users.memberA1).get(`/v1/member/qr-key?gymId=${gymA}`)).body;
    expect(after.keyVersion).toBe(2);
    expect(after.key).not.toBe(before.key);
    expect(after.publicId).toBe(before.publicId);
  });
});

describe.skipIf(!enabled)("scanning a member's code", () => {
  it("credits the visit and shows the staff member who it was", async () => {
    const { users, members } = h.world;
    const { payload } = await memberCode();
    const res = await scan(users.receptionA, payload);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ outcome: "credited", reason: null, replayed: false, member: { id: members.A1, fullName: "Asha Member", status: "active" } });
    expect(res.body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await visits(members.A1)).toBe(1);
    expect((await h.owner.query("select source from core.attendance where member_id = $1", [members.A1])).rows[0].source).toBe("qr");
    expect(Number((await h.owner.query("select count(*) as n from core.audit_event where action = 'attendance.credited'")).rows[0].n)).toBe(1);
  });

  it("counts a second scan the same day once", async () => {
    const { users, members } = h.world;
    const { payload } = await memberCode();
    await scan(users.receptionA, payload);
    h.clock.ms += 31_000;
    const next = (await memberCode()).payload;
    expect(next).not.toBe(payload);
    expect((await scan(users.trainerA2, next)).body.outcome).toBe("already_credited");
    expect(await visits(members.A1)).toBe(1);
  });

  it("answers a retry of the same scan with the original result, even after the code has expired", async () => {
    const { users, members } = h.world;
    const { payload } = await memberCode();
    const event = randomUUID();
    expect((await scan(users.receptionA, payload, event)).body).toMatchObject({ outcome: "credited", replayed: false });
    expect((await scan(users.receptionA, payload, event)).body).toMatchObject({ outcome: "credited", replayed: true, member: { id: members.A1 } });
    h.clock.ms += 10 * 60_000;
    const late = await scan(users.receptionA, payload, event);
    expect(late.body).toMatchObject({ outcome: "credited", replayed: true, member: { fullName: "Asha Member" } });
    expect(await visits(members.A1)).toBe(1);
    // A different scan with the expired code is a different matter.
    expect((await scan(users.receptionA, payload, randomUUID())).body).toMatchObject({ outcome: "rejected", reason: "invalid_code" });
  });

  it("accepts a code for about ninety seconds around the moment it was made, and no longer", async () => {
    const { users } = h.world;
    const { payload } = await memberCode(); // made for the window containing NOON
    const trial = async (offsetMs: number) => {
      h.clock.ms = NOON + offsetMs;
      return (await scan(users.ownerA, payload)).body.outcome as string;
    };
    expect(await trial(-30_000)).toBe("credited"); // the previous window
    await h.owner.query("delete from core.attendance");
    expect(await trial(0)).toBe("credited");
    await h.owner.query("delete from core.attendance");
    expect(await trial(59_000)).toBe("credited"); // still inside the following window
    await h.owner.query("delete from core.attendance");
    expect(await trial(61_000)).toBe("rejected");
    expect(await trial(-61_000)).toBe("rejected");
  });

  it("lets every staff role scan, including a trainer who is not assigned to the member", async () => {
    const { users, members } = h.world;
    for (const [i, user] of [users.trainerA2, users.trainerA1, users.adminA, users.ownerA, users.receptionA].entries()) {
      await h.owner.query("delete from core.attendance");
      const res = await scan(user, (await memberCode()).payload);
      expect(res.body.outcome, `role ${i}`).toBe("credited");
    }
    expect(await visits(members.A1)).toBe(1);
  });

  it("refuses people who are not staff of the gym", async () => {
    const { users } = h.world;
    const { payload } = await memberCode();
    expect((await scan(users.memberA1, payload)).status, "a member").toBe(403);
    expect((await scan(users.stranger, payload)).status).toBe(404);
    expect((await scan(users.ownerB, payload)).status, "another gym's owner at this gym").toBe(404);
    expect((await h.anonymous.post(`/v1/gyms/${h.world.gymA}/attendance/scan`, { payload, eventId: randomUUID() })).status).toBe(401);
  });

  it("treats another gym's code as just an invalid code, and records nothing", async () => {
    const { users, gymB, members } = h.world;
    const { payload } = await memberCode(); // a gym A member's code
    const res = await scan(users.ownerB, payload, randomUUID(), gymB);
    expect(res.body).toMatchObject({ outcome: "rejected", reason: "invalid_code", member: null });
    expect(await visits(members.A1)).toBe(0);
  });

  it("refuses malformed, forged and stale codes without revealing why", async () => {
    const { users, members } = h.world;
    const { info } = await memberCode();
    const real = publicIdBytes(info.publicId);
    const forged = makePayload(randomBytes(32), real, Math.floor(h.clock.ms / 30_000)); // right id, wrong key
    const otherMember = makePayload(deriveMemberKey(master, publicIdBytes(randomUUID()), 1), publicIdBytes(randomUUID()), Math.floor(h.clock.ms / 30_000));
    const attempts = ["", "x", "GR1.", "GR1.AAAA.BBBB", `'; drop table core.attendance; --`, "a".repeat(199), forged, otherMember, makePayload(Buffer.from(info.key, "base64"), real, Math.floor(h.clock.ms / 30_000) + 5)];
    for (const payload of attempts.filter((p) => p.length > 0)) {
      const res = await scan(users.receptionA, payload);
      expect(res.status, payload.slice(0, 20)).toBe(200);
      expect(res.body, payload.slice(0, 20)).toMatchObject({ outcome: "rejected", reason: "invalid_code", member: null });
    }
    expect(await visits(members.A1)).toBe(0);
    expect((await h.owner.query("select count(distinct reason) as n from core.scan_event where result = 'rejected'")).rows[0].n).toBe("1");
  });

  it("validates the request itself", async () => {
    const { users, gymA } = h.world;
    const post = (body: unknown) => h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/scan`, body);
    expect((await post({ payload: "x".repeat(201), eventId: randomUUID() })).status).toBe(400);
    expect((await post({ payload: "GR1.x" })).status).toBe(400);
    expect((await post({ payload: "GR1.x", eventId: "nope" })).status).toBe(400);
    expect((await post({ payload: "GR1.x", eventId: randomUUID(), memberId: h.world.members.A1 })).status, "a member id cannot be supplied").toBe(400);
  });

  it("stops working for a rotated key, and works again with the new one", async () => {
    const { users, members, gymA } = h.world;
    const old = (await memberCode()).payload;
    await h.as(users.adminA).post(`/v1/gyms/${gymA}/members/${members.A1}/qr/rotate`);
    expect((await scan(users.receptionA, old)).body).toMatchObject({ outcome: "rejected", reason: "invalid_code" });
    expect((await scan(users.receptionA, (await memberCode()).payload)).body.outcome).toBe("credited");
  });

  it("says plainly when the member's membership is not active, showing who it was", async () => {
    const { users, members } = h.world;
    const { payload } = await memberCode();
    await h.owner.query("update core.member_membership set status = 'expired' where id = $1", [members.A1]);
    const res = await scan(users.receptionA, payload);
    expect(res.body).toMatchObject({ outcome: "rejected", reason: "not_active", member: { fullName: "Asha Member", status: "expired" } });
    expect(await visits(members.A1)).toBe(0);
  });

  it("credits exactly once when the same code is scanned at several desks at once", async () => {
    const { users, members } = h.world;
    const { payload } = await memberCode();
    const results = await Promise.all([users.receptionA, users.trainerA1, users.trainerA2, users.adminA, users.ownerA, users.receptionA].map((u) => scan(u, payload)));
    expect(results.filter((r) => r.body.outcome === "credited")).toHaveLength(1);
    expect(results.filter((r) => r.body.outcome === "already_credited")).toHaveLength(5);
    expect(await visits(members.A1)).toBe(1);
  });

  it("limits how fast one person can scan", async () => {
    const { users } = h.world;
    const codes: number[] = [];
    for (let i = 0; i < 122; i++) codes.push((await scan(users.receptionA, "GR1.not-a-code")).status);
    expect(codes.slice(0, 120).every((c) => c === 200)).toBe(true);
    expect(codes.slice(120)).toEqual([429, 429]);
  });
});

describe.skipIf(!enabled)("manual check-in", () => {
  it("credits a visit for the front desk, and not for others", async () => {
    const { users, members, gymA } = h.world;
    const manual = (user: string, body: unknown) => h.as(user).post(`/v1/gyms/${gymA}/attendance/manual`, body);
    expect((await manual(users.receptionA, { memberId: members.A2 })).body).toMatchObject({ outcome: "credited", member: { fullName: "Walk-in Wendy" } });
    expect((await h.owner.query("select source from core.attendance where member_id = $1", [members.A2])).rows[0].source).toBe("manual");
    expect((await manual(users.adminA, { memberId: members.A2 })).body.outcome).toBe("already_credited");
    expect((await manual(users.trainerA1, { memberId: members.A1 })).status).toBe(403);
    expect((await manual(users.memberA1, { memberId: members.A1 })).status).toBe(403);
    expect((await manual(users.ownerB, { memberId: members.A1 })).status).toBe(404);
  });

  it("does not know members of other gyms or ids that do not exist", async () => {
    const { users, members, gymA } = h.world;
    for (const memberId of [members.B1, randomUUID()]) {
      expect((await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, { memberId })).body).toMatchObject({ outcome: "rejected", reason: "unknown_member" });
    }
  });

  it("is safe to retry when the device supplies an event id", async () => {
    const { users, members, gymA } = h.world;
    const body = { memberId: members.A2, eventId: randomUUID() };
    expect((await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, body)).body).toMatchObject({ outcome: "credited", replayed: false });
    expect((await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, body)).body).toMatchObject({ outcome: "credited", replayed: true });
  });
});

describe.skipIf(!enabled)("the day's attendance", () => {
  const today = async () => (await h.owner.query("select (now() at time zone 'Asia/Kolkata')::date::text as d")).rows[0].d as string;

  it("lists today's visits, newest first, scoped by role", async () => {
    const { users, members, gymA } = h.world;
    await scan(users.receptionA, (await memberCode()).payload);
    await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, { memberId: members.A2 });
    const all = await h.as(users.receptionA).get(`/v1/gyms/${gymA}/attendance`);
    expect(all.status).toBe(200);
    expect(all.body.date).toBe(await today());
    expect(all.body.items.map((i: { fullName: string }) => i.fullName)).toEqual(["Walk-in Wendy", "Asha Member"]);
    expect(all.body.items[1]).toMatchObject({ source: "qr", voided: false, memberId: members.A1 });
    expect((await h.as(users.trainerA1).get(`/v1/gyms/${gymA}/attendance`)).body.items.map((i: { fullName: string }) => i.fullName), "a trainer sees assigned members only").toEqual(["Asha Member"]);
    expect((await h.as(users.trainerA2).get(`/v1/gyms/${gymA}/attendance`)).body.items).toEqual([]);
    expect((await h.as(users.memberA1).get(`/v1/gyms/${gymA}/attendance`)).status).toBe(403);
    expect((await h.as(users.ownerB).get(`/v1/gyms/${gymA}/attendance`)).status).toBe(404);
  });

  it("can show another day, and refuses a malformed date", async () => {
    const { users, gymA } = h.world;
    await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, { memberId: h.world.members.A2 });
    expect((await h.as(users.receptionA).get(`/v1/gyms/${gymA}/attendance?date=2020-01-01`)).body).toEqual({ date: "2020-01-01", items: [] });
    expect((await h.as(users.receptionA).get(`/v1/gyms/${gymA}/attendance?date=yesterday`)).status).toBe(400);
  });

  it("lets an owner or admin cancel a visit with a reason; it then disappears from the day and can be credited again", async () => {
    const { users, members, gymA } = h.world;
    await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, { memberId: members.A2 });
    const id = (await h.as(users.receptionA).get(`/v1/gyms/${gymA}/attendance`)).body.items[0].id;
    const cancel = (user: string, body: unknown = { reason: "scanned by mistake" }) => h.as(user).post(`/v1/gyms/${gymA}/attendance/${id}/void`, body);
    expect((await cancel(users.receptionA)).status).toBe(403);
    expect((await cancel(users.trainerA1)).status).toBe(403);
    expect((await cancel(users.adminA, {})).status, "a reason is required").toBe(400);
    expect((await cancel(users.adminA)).status).toBe(204);
    expect((await cancel(users.ownerA)).status, "already cancelled").toBe(404);
    expect((await h.as(users.receptionA).get(`/v1/gyms/${gymA}/attendance`)).body.items).toEqual([]);
    const withVoided = (await h.as(users.receptionA).get(`/v1/gyms/${gymA}/attendance?includeVoided=true`)).body.items;
    expect(withVoided).toMatchObject([{ voided: true, voidReason: "scanned by mistake" }]);
    expect((await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, { memberId: members.A2 })).body.outcome).toBe("credited");
    expect(Number((await h.owner.query("select count(*) as n from core.audit_event where action = 'attendance.voided'")).rows[0].n)).toBe(1);
  });

  it("will not cancel another gym's visit", async () => {
    const { users, members, gymA, gymB } = h.world;
    await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, { memberId: members.A2 });
    const id = (await h.as(users.receptionA).get(`/v1/gyms/${gymA}/attendance`)).body.items[0].id;
    expect((await h.as(users.ownerB).post(`/v1/gyms/${gymB}/attendance/${id}/void`, { reason: "x" })).status).toBe(404);
    expect((await h.as(users.ownerB).post(`/v1/gyms/${gymA}/attendance/${id}/void`, { reason: "x" })).status).toBe(404);
  });

  it("shows a member their own visits only", async () => {
    const { users, gymA } = h.world;
    await scan(users.receptionA, (await memberCode()).payload);
    await h.as(users.receptionA).post(`/v1/gyms/${gymA}/attendance/manual`, { memberId: h.world.members.A2 });
    const mine = await h.as(users.memberA1).get(`/v1/member/attendance?gymId=${gymA}`);
    expect(mine.body).toEqual({ gymId: gymA, thisMonth: 1, recentDates: [await today()] });
    expect((await h.as(users.stranger).get(`/v1/member/attendance?gymId=${gymA}`)).status).toBe(404);
    expect((await h.as(users.ownerA).get(`/v1/member/attendance?gymId=${gymA}`)).status, "staff who are not members").toBe(404);
  });

  it("rotating a key is for the front desk, in this gym only", async () => {
    const { users, members, gymA } = h.world;
    const rotate = (user: string, member: string) => h.as(user).post(`/v1/gyms/${gymA}/members/${member}/qr/rotate`);
    expect((await rotate(users.trainerA1, members.A1)).status).toBe(403);
    expect((await rotate(users.memberA1, members.A1)).status).toBe(403);
    expect((await rotate(users.ownerA, members.B1)).status).toBe(404);
    expect((await rotate(users.ownerA, members.A1)).body).toEqual({ keyVersion: 2 });
    expect((await rotate(users.ownerA, members.A1)).body).toEqual({ keyVersion: 3 });
    expect(Number((await h.owner.query("select count(*) as n from core.audit_event where action = 'member.qr_rotated'")).rows[0].n)).toBe(2);
  });
});
