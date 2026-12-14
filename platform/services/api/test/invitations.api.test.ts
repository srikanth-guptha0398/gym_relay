import { randomUUID } from "node:crypto";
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

const PASSWORD = "a-long-test-password-1";
const inviteStaff = async (email: string, role: string, by = h.world.users.ownerA) => {
  const res = await h.as(by).post(`/v1/gyms/${h.world.gymA}/staff/invitations`, { email, role });
  return { id: res.body.invitation.id as string, token: tokenFromMail(h.mail.sent[h.mail.sent.length - 1]?.text ?? "") };
};
const inviteMember = async (memberId: string) => {
  const res = await h.as(h.world.users.receptionA).post(`/v1/gyms/${h.world.gymA}/members/${memberId}/invitation`);
  return { id: res.body.invitation.id as string, token: tokenFromMail(h.mail.sent[h.mail.sent.length - 1]?.text ?? "") };
};
const accept = (token: string, extra: Record<string, unknown> = {}) => h.anonymous.post("/v1/invitations/accept", { token, password: PASSWORD, displayName: "New Person", ...extra });

describe.skipIf(!enabled)("managing a gym's invitations", () => {
  it("lists them for those who manage them, narrowed by role", async () => {
    const { users, members, gymA } = h.world;
    await inviteStaff("coach@example.test", "trainer");
    await inviteMember(members.A2);
    const list = (user: string, status = "") => h.as(user).get(`/v1/gyms/${gymA}/invitations${status}`);
    expect((await list(users.ownerA)).body.items).toHaveLength(2);
    expect((await list(users.adminA)).body.items).toHaveLength(2);
    expect((await list(users.receptionA)).body.items.map((i: { kind: string }) => i.kind), "reception sees member invitations only").toEqual(["member"]);
    expect((await list(users.trainerA1)).status).toBe(403);
    expect((await list(users.memberA1)).status).toBe(403);
    expect((await list(users.ownerB)).status).toBe(404);
    expect((await list(users.ownerA, "?status=revoked")).body.items).toEqual([]);
  });

  it("shows an invitation past its date as expired", async () => {
    const { users, gymA } = h.world;
    const { id } = await inviteStaff("old@example.test", "trainer");
    await h.owner.query("update core.invitation set expires_at = now() - interval '1 hour' where id = $1", [id]);
    expect((await h.as(users.ownerA).get(`/v1/gyms/${gymA}/invitations?status=pending`)).body.items).toEqual([]);
    expect((await h.as(users.ownerA).get(`/v1/gyms/${gymA}/invitations?status=expired`)).body.items.map((i: { id: string }) => i.id)).toEqual([id]);
  });

  it("cancels an invitation so its link stops working", async () => {
    const { users, gymA } = h.world;
    const { id, token } = await inviteStaff("cancel@example.test", "trainer");
    expect((await h.as(users.adminA).post(`/v1/gyms/${gymA}/invitations/${id}/revoke`)).status).toBe(204);
    expect((await h.anonymous.get(`/v1/invitations/lookup?token=${token}`)).body.status).toBe("revoked");
    expect((await accept(token)).status).toBe(409);
    expect((await h.as(users.adminA).post(`/v1/gyms/${gymA}/invitations/${id}/revoke`)).status, "nothing pending to cancel").toBe(404);
    expect((await h.as(users.adminA).post(`/v1/gyms/${gymA}/invitations/${id}/resend`)).status, "a cancelled invitation is not revived").toBe(409);
    expect(h.goTrueCalls.created).toEqual([]);
  });

  it("lets reception cancel member invitations but not staff ones", async () => {
    const { users, members, gymA } = h.world;
    const staff = await inviteStaff("s@example.test", "trainer");
    const member = await inviteMember(members.A2);
    expect((await h.as(users.receptionA).post(`/v1/gyms/${gymA}/invitations/${staff.id}/revoke`)).status).toBe(404);
    expect((await h.as(users.receptionA).post(`/v1/gyms/${gymA}/invitations/${member.id}/revoke`)).status).toBe(204);
  });

  it("renews an expired invitation with a new working link", async () => {
    const { users, gymA } = h.world;
    const { id, token } = await inviteStaff("renew@example.test", "trainer");
    await h.owner.query("update core.invitation set expires_at = now() - interval '1 hour' where id = $1", [id]);
    expect((await accept(token)).status, "the expired link is refused").toBe(409);
    const resend = await h.as(users.ownerA).post(`/v1/gyms/${gymA}/invitations/${id}/resend`);
    expect(resend.body.invitation.status).toBe("pending");
    const fresh = tokenFromMail(h.mail.sent[h.mail.sent.length - 1]?.text ?? "");
    expect(fresh).not.toBe(token);
    expect((await accept(fresh)).status).toBe(200);
  });

  it("will not resend what was accepted, or reach another gym's invitation", async () => {
    const { users, gymA, gymB } = h.world;
    const { id, token } = await inviteStaff("done@example.test", "trainer");
    await accept(token);
    expect((await h.as(users.ownerA).post(`/v1/gyms/${gymA}/invitations/${id}/resend`)).status).toBe(409);
    expect((await h.as(users.ownerB).post(`/v1/gyms/${gymB}/invitations/${id}/resend`)).status, "the id belongs to gym A").toBe(404);
    expect((await h.as(users.ownerA).post(`/v1/gyms/${gymA}/invitations/${randomUUID()}/resend`)).status).toBe(404);
  });
});

describe.skipIf(!enabled)("looking at an invitation link", () => {
  it("shows the gym's name, colour and the role offered, and nothing else", async () => {
    await inviteStaff("look@example.test", "reception");
    const token = tokenFromMail(h.mail.sent[0]?.text ?? "");
    const res = await h.anonymous.get(`/v1/invitations/lookup?token=${token}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "pending", kind: "staff", staffRole: "reception", email: "look@example.test", gymName: "Iron Works", primaryColor: "#4FD1C5" });
    expect(Object.keys(res.body).sort()).toEqual(["email", "expiresAt", "gymName", "kind", "primaryColor", "staffRole", "status"]);
  });

  it("refuses unknown and malformed links without revealing anything", async () => {
    expect((await h.anonymous.get(`/v1/invitations/lookup?token=${"A".repeat(43)}`)).status).toBe(404);
    expect((await h.anonymous.get("/v1/invitations/lookup?token=short")).status).toBe(400);
    expect((await h.anonymous.get("/v1/invitations/lookup")).status).toBe(400);
  });

  it("limits how fast links can be tried", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 32; i++) codes.push((await h.anonymous.get(`/v1/invitations/lookup?token=${"B".repeat(43)}`)).status);
    expect(codes.slice(0, 30).every((c) => c === 404)).toBe(true);
    expect(codes.slice(30)).toEqual([429, 429]);
  });
});

describe.skipIf(!enabled)("accepting an invitation with a new account", () => {
  it("creates the account for the invited address, the team membership, and signs the person in", async () => {
    const { gymA } = h.world;
    const { token } = await inviteStaff("coach@example.test", "trainer");
    const res = await accept(token, { displayName: "Coach Carl" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ gymId: gymA, kind: "staff", session: { accessToken: "a.b.c" } });
    const created = h.goTrueCalls.created[0];
    expect(created).toMatchObject({ email: "coach@example.test", password: PASSWORD });
    const membership = (await h.owner.query("select role, status from core.staff_membership where user_id = $1", [created?.userId])).rows;
    expect(membership).toEqual([{ role: "trainer", status: "active" }]);
    expect((await h.owner.query("select display_name from core.user_profile where user_id = $1", [created?.userId])).rows[0].display_name).toBe("Coach Carl");
    expect((await h.as(created?.userId ?? "").get("/v1/me")).body.staff).toMatchObject([{ gymId: gymA, role: "trainer" }]);
  });

  it("links a member invitation to the existing member record and activates it", async () => {
    const { members, users, gymA } = h.world;
    const { token } = await inviteMember(members.A2);
    const res = await accept(token, { displayName: "Wendy W" });
    expect(res.body).toMatchObject({ kind: "member", gymId: gymA });
    const userId = h.goTrueCalls.created[0]?.userId;
    expect((await h.owner.query("select user_id, status from core.member_membership where id = $1", [members.A2])).rows[0]).toEqual({ user_id: userId, status: "active" });
    expect((await h.as(users.receptionA).get(`/v1/gyms/${gymA}/members?query=wendy`)).body.items[0]).toMatchObject({ hasAccount: true, invitation: "accepted" });
  });

  it("works exactly once", async () => {
    const { token } = await inviteStaff("once@example.test", "trainer");
    expect((await accept(token)).status).toBe(200);
    const second = await accept(token);
    expect(second.status).toBe(409);
    expect(second.body.error.message).toContain("already been used");
    expect(h.goTrueCalls.created).toHaveLength(1);
  });

  it("refuses expired, cancelled, unknown and malformed links without creating an account", async () => {
    const expired = await inviteStaff("exp@example.test", "trainer");
    await h.owner.query("update core.invitation set expires_at = now() - interval '1 minute' where id = $1", [expired.id]);
    expect((await accept(expired.token)).body.error.message).toContain("expired");
    expect((await accept("C".repeat(43))).status).toBe(404);
    expect((await accept("short")).status).toBe(400);
    expect(h.goTrueCalls.created).toEqual([]);
  });

  it("refuses weak input before doing anything", async () => {
    const { token } = await inviteStaff("weak@example.test", "trainer");
    expect((await accept(token, { password: "short" })).status).toBe(400);
    expect((await accept(token, { displayName: "" })).status).toBe(400);
    expect((await accept(token, { role: "owner" })).status, "extra fields are refused").toBe(400);
    expect(h.goTrueCalls.created).toEqual([]);
  });

  it("tells a person who already has an account to sign in, and changes nothing", async () => {
    const exists = await startHarness({ adminCreateUser: async () => "exists" });
    try {
      const staff = await exists.as(exists.world.users.ownerA).post(`/v1/gyms/${exists.world.gymA}/staff/invitations`, { email: "known@example.test", role: "trainer" });
      const token = tokenFromMail(exists.mail.sent[0]?.text ?? "");
      const res = await exists.anonymous.post("/v1/invitations/accept", { token, password: PASSWORD, displayName: "Known" });
      expect(res.status).toBe(409);
      expect(res.body.error.details.code).toBe("account_exists");
      expect(Number((await exists.owner.query("select status = 'pending' as pending from core.invitation where id = $1", [staff.body.invitation.id])).rows[0].pending)).toBe(1);
    } finally {
      await exists.close();
      await h.reset();
    }
  });

  it("removes the account it just made when the invitation turns out not to be usable", async () => {
    const { members } = h.world;
    const { token } = await inviteMember(members.A2);
    // Someone else gets linked to this member between the link being checked and being used.
    await h.owner.query("update core.member_membership set user_id = $2 where id = $1", [members.A2, randomUUID()]);
    const res = await accept(token);
    expect(res.status).toBe(409);
    expect(h.goTrueCalls.created).toHaveLength(1);
    expect(h.goTrueCalls.deleted).toEqual([h.goTrueCalls.created[0]?.userId]);
  });

  it("still succeeds if the follow-up sign-in fails, leaving the person to sign in themselves", async () => {
    const quirky = await startHarness({ passwordLogin: async () => "invalid_credentials" });
    try {
      await quirky.as(quirky.world.users.ownerA).post(`/v1/gyms/${quirky.world.gymA}/staff/invitations`, { email: "nologin@example.test", role: "trainer" });
      const res = await quirky.anonymous.post("/v1/invitations/accept", { token: tokenFromMail(quirky.mail.sent[0]?.text ?? ""), password: PASSWORD, displayName: "N" });
      expect(res.status).toBe(200);
      expect(res.body.session).toBeNull();
    } finally {
      await quirky.close();
      await h.reset();
    }
  });

  it("lets only one of several simultaneous attempts through", async () => {
    const { token } = await inviteStaff("race@example.test", "trainer");
    const results = await Promise.all(Array.from({ length: 6 }, () => accept(token)));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(Number((await h.owner.query("select count(*) as n from core.staff_membership where gym_id = $1 and user_id = any($2::uuid[])", [h.world.gymA, h.goTrueCalls.created.map((c) => c.userId)])).rows[0].n)).toBe(1);
    // Every account created for a losing attempt was removed again.
    expect(h.goTrueCalls.created.length - 1).toBe(h.goTrueCalls.deleted.length);
  });
});

describe.skipIf(!enabled)("accepting while already signed in", () => {
  it("adds the membership to the existing account when the verified email matches", async () => {
    const { users, gymA } = h.world;
    const { token } = await inviteStaff("invitee@example.test", "reception");
    const res = await h.as(users.stranger, "invitee@example.test").post("/v1/invitations/accept-existing", { token });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ gymId: gymA, kind: "staff", session: null });
    expect((await h.as(users.stranger).get("/v1/me")).body.staff).toMatchObject([{ gymId: gymA, role: "reception" }]);
  });

  it("refuses a different verified address, and anyone not signed in", async () => {
    const { users } = h.world;
    const { token } = await inviteStaff("invitee@example.test", "reception");
    const wrong = await h.as(users.stranger, "someone-else@example.test").post("/v1/invitations/accept-existing", { token });
    expect(wrong.status).toBe(409);
    expect(wrong.body.error.message).toContain("different email");
    expect((await h.anonymous.post("/v1/invitations/accept-existing", { token })).status).toBe(401);
    expect((await h.as(users.stranger, "invitee@example.test").post("/v1/invitations/accept-existing", { token })).status, "the refused attempts did not use it up").toBe(200);
    expect((await h.as(users.stranger, "invitee@example.test").post("/v1/invitations/accept-existing", { token })).status).toBe(409);
  });

  it("lets one account hold roles in several gyms without mixing them", async () => {
    const { users, gymA, gymB } = h.world;
    const invitation = await inviteStaff("both@example.test", "trainer");
    expect((await h.as(users.both, "both@example.test").post("/v1/invitations/accept-existing", { token: invitation.token })).status).toBe(200);
    const me = (await h.as(users.both).get("/v1/me")).body;
    expect(me.staff.map((s: { gymId: string; role: string }) => `${s.gymId === gymA ? "A" : "B"}:${s.role}`).sort()).toEqual(["A:trainer", "B:admin"]);
    expect(me.member.map((m: { gymId: string }) => m.gymId)).toEqual([gymA]);
    expect(gymB).toBeTruthy();
  });
});
