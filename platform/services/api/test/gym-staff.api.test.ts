import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startHarness, tokenFromMail, type Harness } from "./harness.js";

const enabled = Boolean(process.env.DATABASE_URL && process.env.OWNER_DATABASE_URL);
let h: Harness;
beforeAll(async () => {
  if (enabled) h = await startHarness();
});
afterAll(async () => {
  await h?.close();
});
beforeEach(async () => {
  if (enabled) await h.reset();
});

const auditCount = async (action: string) => Number((await h.owner.query("select count(*) as n from core.audit_event where action = $1", [action])).rows[0].n);

describe.skipIf(!enabled)("gym settings", () => {
  it("is readable by that gym's staff and members, and by nobody else", async () => {
    const { world: w } = h;
    expect((await h.as(w.users.ownerA).get(`/v1/gyms/${w.gymA}`)).body).toMatchObject({ id: w.gymA, name: "Iron Works", primaryColor: "#4FD1C5", timezone: "Asia/Kolkata", status: "active" });
    expect((await h.as(w.users.memberA1).get(`/v1/gyms/${w.gymA}`)).status).toBe(200);
    expect((await h.as(w.users.stranger).get(`/v1/gyms/${w.gymA}`)).status).toBe(404);
    expect((await h.as(w.users.ownerB).get(`/v1/gyms/${w.gymA}`)).status).toBe(404);
    expect((await h.anonymous.get(`/v1/gyms/${w.gymA}`)).status).toBe(401);
    expect((await h.as(w.users.ownerA).get("/v1/gyms/not-a-uuid")).status).toBe(400);
  });

  it("can be renamed by owner and admin only, and only with sensible values", async () => {
    const { world: w } = h;
    const patch = (user: string, body: unknown) => h.as(user).patch(`/v1/gyms/${w.gymA}`, body);
    const ok = await patch(w.users.adminA, { name: "Iron Works Pune", timezone: "Asia/Kolkata" });
    expect(ok.status).toBe(200);
    expect(ok.body.name).toBe("Iron Works Pune");
    for (const user of [w.users.trainerA1, w.users.receptionA, w.users.memberA1]) expect((await patch(user, { name: "Hijacked" })).status, user).toBe(403);
    expect((await patch(w.users.stranger, { name: "Hijacked" })).status).toBe(404);
    expect((await patch(w.users.ownerA, { timezone: "Mars/Olympus" })).status).toBe(400);
    expect((await patch(w.users.ownerA, { name: "x" })).status).toBe(400);
    expect((await patch(w.users.ownerA, {})).status).toBe(400);
    expect((await patch(w.users.ownerA, { status: "suspended" })).status, "a gym cannot suspend itself").toBe(400);
    expect(await auditCount("gym.updated")).toBe(1);
  });

  it("changes brand colour only to one that stays readable in the app", async () => {
    const { world: w } = h;
    const put = (user: string, primaryColor: string) => h.as(user).put(`/v1/gyms/${w.gymA}/theme`, { primaryColor });
    const ok = await put(w.users.ownerA, "#ffb020");
    expect(ok.status).toBe(200);
    expect(ok.body.primaryColor).toBe("#FFB020");
    expect((await h.as(w.users.memberA1).get("/v1/me")).body.member[0].primaryColor).toBe("#FFB020");

    const dark = await put(w.users.ownerA, "#101820");
    expect(dark.status).toBe(400);
    expect(dark.body.error.details.problems).toContain("too_dark_for_background");
    const mid = await put(w.users.ownerA, "#787878");
    expect(mid.status).toBe(400);
    expect(mid.body.error.details.problems).toContain("label_unreadable");
    expect((await put(w.users.ownerA, "red")).status).toBe(400);
    expect((await put(w.users.trainerA1, "#FFB020")).status).toBe(403);
    expect((await put(w.users.memberA1, "#FFB020")).status).toBe(403);
    expect((await h.as(w.users.ownerA).get(`/v1/gyms/${w.gymA}`)).body.primaryColor).toBe("#FFB020");
    expect(await auditCount("theme.updated")).toBe(1);
  });
});

describe.skipIf(!enabled)("staff", () => {
  it("lists the team for every staff role, but not for members or outsiders", async () => {
    const { world: w } = h;
    const list = await h.as(w.users.receptionA).get(`/v1/gyms/${w.gymA}/staff`);
    expect(list.status).toBe(200);
    expect(list.body.items.map((s: { role: string }) => s.role)).toEqual(["owner", "admin", "trainer", "trainer", "reception"]);
    expect(list.body.items[0]).toMatchObject({ displayName: "ownerA", status: "active" });
    expect((await h.as(w.users.memberA1).get(`/v1/gyms/${w.gymA}/staff`)).status).toBe(403);
    expect((await h.as(w.users.ownerB).get(`/v1/gyms/${w.gymA}/staff`)).status).toBe(404);
  });

  it("invites by email with a one-time link, storing only the hash", async () => {
    const { world: w } = h;
    const res = await h.as(w.users.ownerA).post(`/v1/gyms/${w.gymA}/staff/invitations`, { email: "New.Coach@Example.test", role: "trainer" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ emailSent: true, invitation: { email: "new.coach@example.test", kind: "staff", staffRole: "trainer", status: "pending" } });
    const mail = h.mail.sent[0];
    expect(mail?.to).toBe("new.coach@example.test");
    expect(mail?.text).toContain("http://dash.test/invite/");
    expect(mail?.subject).toContain("Iron Works");
    const token = tokenFromMail(mail?.text ?? "");
    const row = (await h.owner.query("select encode(token_hash, 'hex') as hash, status from core.invitation where email = 'new.coach@example.test'")).rows[0];
    expect(row.hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(await auditCount("invitation.issued")).toBe(1);
  });

  it("lets an admin invite trainers but not owners, and nobody below admin invite anyone", async () => {
    const { world: w } = h;
    const invite = (user: string, role: string) => h.as(user).post(`/v1/gyms/${w.gymA}/staff/invitations`, { email: `${role}-${user.slice(0, 4)}@example.test`, role });
    expect((await invite(w.users.adminA, "owner")).status).toBe(403);
    expect((await invite(w.users.adminA, "trainer")).status).toBe(201);
    expect((await invite(w.users.ownerA, "owner")).status).toBe(201);
    for (const user of [w.users.trainerA1, w.users.receptionA, w.users.memberA1]) expect((await invite(user, "trainer")).status, user).toBe(403);
    expect((await invite(w.users.stranger, "trainer")).status).toBe(404);
  });

  it("renews a pending invitation with a fresh link and keeps one pending row", async () => {
    const { world: w } = h;
    const url = `/v1/gyms/${w.gymA}/staff/invitations`;
    await h.as(w.users.ownerA).post(url, { email: "twice@example.test", role: "trainer" });
    await h.as(w.users.ownerA).post(url, { email: "twice@example.test", role: "trainer" });
    const [first, second] = h.mail.sent.map((m) => tokenFromMail(m.text));
    expect(first).not.toBe(second);
    expect((await h.anonymous.get(`/v1/invitations/lookup?token=${first}`)).status, "the old link stops working").toBe(404);
    expect((await h.anonymous.get(`/v1/invitations/lookup?token=${second}`)).status).toBe(200);
    expect(Number((await h.owner.query("select count(*) as n from core.invitation where email = 'twice@example.test' and status = 'pending'")).rows[0].n)).toBe(1);
  });

  it("replaces, rather than edits, a pending invitation when the offered role changes", async () => {
    const { world: w } = h;
    const url = `/v1/gyms/${w.gymA}/staff/invitations`;
    await h.as(w.users.ownerA).post(url, { email: "role@example.test", role: "trainer" });
    await h.as(w.users.ownerA).post(url, { email: "role@example.test", role: "admin" });
    const rows = (await h.owner.query("select staff_role, status from core.invitation where email = 'role@example.test' order by created_at")).rows;
    expect(rows).toEqual([{ staff_role: "trainer", status: "revoked" }, { staff_role: "admin", status: "pending" }]);
  });

  it("keeps the invitation when the email cannot be sent, and can resend it", async () => {
    const { world: w } = h;
    h.mail.failing.value = true;
    const res = await h.as(w.users.ownerA).post(`/v1/gyms/${w.gymA}/staff/invitations`, { email: "late@example.test", role: "reception" });
    expect(res.status).toBe(201);
    expect(res.body.emailSent).toBe(false);
    const id = res.body.invitation.id;
    expect(Number((await h.owner.query("select send_count from core.invitation where id = $1", [id])).rows[0].send_count)).toBe(0);
    h.mail.failing.value = false;
    const resent = await h.as(w.users.ownerA).post(`/v1/gyms/${w.gymA}/invitations/${id}/resend`);
    expect(resent.body.emailSent).toBe(true);
    expect(Number((await h.owner.query("select send_count from core.invitation where id = $1", [id])).rows[0].send_count)).toBe(1);
  });

  it("protects owners: an admin cannot change or promote to owner, and the last owner cannot step down", async () => {
    const { world: w } = h;
    const patch = (user: string, staffId: string, body: unknown) => h.as(user).patch(`/v1/gyms/${w.gymA}/staff/${staffId}`, body);
    expect((await patch(w.users.adminA, w.staff.ownerA, { status: "removed" })).status).toBe(403);
    expect((await patch(w.users.adminA, w.staff.trainerA1, { role: "owner" })).status).toBe(403);
    expect((await patch(w.users.ownerA, w.staff.ownerA, { role: "admin" })).status).toBe(409);
    expect((await patch(w.users.ownerA, w.staff.ownerA, { status: "removed" })).status).toBe(409);
    // With a second owner in place the first may step down.
    await h.as(w.users.ownerA).patch(`/v1/gyms/${w.gymA}/staff/${w.staff.adminA}`, { role: "owner" });
    expect((await patch(w.users.ownerA, w.staff.ownerA, { role: "admin" })).status).toBe(200);
  });

  it("changes roles and removes people, taking effect on their very next request", async () => {
    const { world: w } = h;
    const patch = (staffId: string, body: unknown) => h.as(w.users.adminA).patch(`/v1/gyms/${w.gymA}/staff/${staffId}`, body);
    expect((await patch(w.staff.trainerA2, { role: "reception" })).body).toMatchObject({ role: "reception", status: "active" });
    expect((await h.as(w.users.trainerA1).get("/v1/me")).body.staff).toHaveLength(1);
    expect((await patch(w.staff.trainerA1, { status: "removed" })).body.status).toBe("removed");
    expect((await h.as(w.users.trainerA1).get("/v1/me")).body.staff).toEqual([]);
    expect((await h.as(w.users.trainerA1).get(`/v1/gyms/${w.gymA}/staff`)).status).toBe(404);
    expect(await auditCount("staff.removed")).toBe(1);
  });

  it("will not touch another gym's team or accept unknown fields", async () => {
    const { world: w } = h;
    expect((await h.as(w.users.ownerA).patch(`/v1/gyms/${w.gymA}/staff/${w.staff.ownerB}`, { role: "admin" })).status).toBe(404);
    expect((await h.as(w.users.trainerA1).patch(`/v1/gyms/${w.gymA}/staff/${w.staff.trainerA2}`, { role: "admin" })).status).toBe(403);
    expect((await h.as(w.users.ownerA).patch(`/v1/gyms/${w.gymA}/staff/${w.staff.trainerA2}`, { gymId: w.gymB })).status).toBe(400);
    expect((await h.as(w.users.ownerA).patch(`/v1/gyms/${w.gymA}/staff/${w.staff.trainerA2}`, {})).status).toBe(400);
  });
});

describe.skipIf(!enabled)("overview", () => {
  it("counts what each role may see", async () => {
    const { world: w } = h;
    const owner = await h.as(w.users.ownerA).get(`/v1/gyms/${w.gymA}/overview`);
    expect(owner.status).toBe(200);
    expect(owner.body).toMatchObject({ gymId: w.gymA, members: { total: 3, active: 3, paused: 0, expired: 0, withAccount: 2 }, visitsToday: 0, pendingInvitations: 0, staff: 5 });
    const trainer = await h.as(w.users.trainerA1).get(`/v1/gyms/${w.gymA}/overview`);
    expect(trainer.body.members.total, "a trainer's numbers cover assigned members only").toBe(1);
    expect(trainer.body.pendingInvitations).toBeNull();
    expect((await h.as(w.users.memberA1).get(`/v1/gyms/${w.gymA}/overview`)).status).toBe(403);
    expect((await h.as(w.users.ownerB).get(`/v1/gyms/${w.gymA}/overview`)).status).toBe(404);
  });

  it("reflects visits, invitations, pauses and archived members", async () => {
    const { world: w } = h;
    await h.as(w.users.receptionA).post(`/v1/gyms/${w.gymA}/attendance/manual`, { memberId: w.members.A2 });
    await h.as(w.users.ownerA).post(`/v1/gyms/${w.gymA}/staff/invitations`, { email: "next@example.test", role: "trainer" });
    await h.owner.query("update core.member_membership set status = 'paused' where id = $1", [w.members.A1]);
    await h.owner.query("update core.member_membership set status = 'archived' where id = $1", [w.members.A3]);
    const res = await h.as(w.users.ownerA).get(`/v1/gyms/${w.gymA}/overview`);
    expect(res.body).toMatchObject({ members: { total: 2, active: 1, paused: 1, withAccount: 1 }, visitsToday: 1, pendingInvitations: 1 });
  });
});
