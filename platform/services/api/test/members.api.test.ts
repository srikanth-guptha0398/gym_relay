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

const base = () => `/v1/gyms/${h.world.gymA}/members`;
const memberCount = async () => Number((await h.owner.query("select count(*) as n from core.member_membership where gym_id = $1", [h.world.gymA])).rows[0].n);
const names = (body: { items: { fullName: string }[] }) => body.items.map((m) => m.fullName);

describe.skipIf(!enabled)("adding and editing members", () => {
  it("creates a member with tidy values and the next member number", async () => {
    const { users } = h.world;
    const res = await h.as(users.receptionA).post(base(), { fullName: "  Zed Zebra ", email: "ZED@Example.test", phone: "", startDate: "2026-01-01" });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ fullName: "Zed Zebra", email: "zed@example.test", phone: null, memberNumber: "0001", status: "active", startDate: "2026-01-01", endDate: null, hasAccount: false, invitation: null });
    expect((await h.as(users.receptionA).post(base(), { fullName: "Second" })).body.memberNumber).toBe("0002");
    expect((await h.as(users.receptionA).post(base(), { fullName: "Chosen", memberNumber: "VIP-1" })).body.memberNumber).toBe("VIP-1");
    expect((await h.as(users.receptionA).post(base(), { fullName: "Next" })).body.memberNumber).toBe("0003");
  });

  it("refuses duplicates with a plain message, and bad values", async () => {
    const { users } = h.world;
    const post = (body: unknown) => h.as(users.receptionA).post(base(), body);
    await post({ fullName: "One", email: "dup@example.test", memberNumber: "X1" });
    const sameEmail = await post({ fullName: "Two", email: "DUP@example.test" });
    expect(sameEmail.status).toBe(409);
    expect(sameEmail.body.error.message).toBe("A member with this email already exists in this gym.");
    expect((await post({ fullName: "Three", memberNumber: "X1" })).body.error.message).toBe("That member number is already used in this gym.");
    expect((await post({ fullName: "Bad", email: "nope" })).status).toBe(400);
    expect((await post({ fullName: "" })).status).toBe(400);
    expect((await post({ fullName: "Backwards", startDate: "2026-06-01", endDate: "2026-05-01" })).status).toBe(400);
    expect((await post({ fullName: "Unknown field", qrPublicId: "x" })).status).toBe(400);
    expect((await post({ fullName: "Archived on creation", status: "archived" })).status).toBe(400);
  });

  it("allows the same email in a different gym", async () => {
    const { users, gymB } = h.world;
    const res = await h.as(users.ownerB).post(`/v1/gyms/${gymB}/members`, { fullName: "Other Gym Asha", email: "asha@example.test" });
    expect(res.status).toBe(201);
  });

  it("allows only front-desk roles to add, and only into their own gym", async () => {
    const { users, gymA } = h.world;
    for (const user of [users.ownerA, users.adminA, users.receptionA]) expect((await h.as(user).post(base(), { fullName: `By ${user.slice(0, 4)}` })).status, user).toBe(201);
    for (const user of [users.trainerA1, users.memberA1]) expect((await h.as(user).post(base(), { fullName: "Nope" })).status, user).toBe(403);
    expect((await h.as(users.ownerB).post(`/v1/gyms/${gymA}/members`, { fullName: "Intruder" })).status).toBe(404);
  });

  it("edits fields, clears a value with null, and records status changes", async () => {
    const { users, members } = h.world;
    const url = `${base()}/${members.A2}`;
    expect((await h.as(users.receptionA).patch(url, { phone: "555-0100", memberNumber: "W-1" })).body).toMatchObject({ phone: "555-0100", memberNumber: "W-1" });
    expect((await h.as(users.receptionA).patch(url, { phone: null })).body.phone).toBeNull();
    expect((await h.as(users.adminA).patch(url, { status: "paused" })).body.status).toBe("paused");
    expect(Number((await h.owner.query("select count(*) as n from core.audit_event where action = 'member.status_changed'")).rows[0].n)).toBe(1);
    expect((await h.as(users.receptionA).patch(url, {})).status).toBe(400);
    expect((await h.as(users.receptionA).patch(url, { userId: users.stranger })).status).toBe(400);
    expect((await h.as(users.trainerA1).patch(url, { phone: "1" })).status).toBe(403);
  });

  it("does not let the email change once the member has an account", async () => {
    const { users, members } = h.world;
    const withAccount = await h.as(users.receptionA).patch(`${base()}/${members.A1}`, { email: "changed@example.test" });
    expect(withAccount.status).toBe(409);
    expect((await h.as(users.receptionA).patch(`${base()}/${members.A2}`, { email: "changed@example.test" })).status).toBe(200);
  });

  it("will not reach a member of another gym through this gym's address", async () => {
    const { users, members } = h.world;
    expect((await h.as(users.ownerA).patch(`${base()}/${members.B1}`, { fullName: "Hacked" })).status).toBe(404);
    expect((await h.as(users.ownerA).post(`${base()}/${members.B1}/invitation`)).status).toBe(404);
  });
});

describe.skipIf(!enabled)("listing and searching members", () => {
  it("lists the roster in name order, with account and invitation state", async () => {
    const { users } = h.world;
    const res = await h.as(users.receptionA).get(base());
    expect(res.status).toBe(200);
    expect(names(res.body)).toEqual(["Asha Member", "Both Person", "Walk-in Wendy"]);
    expect(res.body.items.map((m: { hasAccount: boolean }) => m.hasAccount)).toEqual([true, true, false]);
    expect(res.body.nextCursor).toBeNull();
  });

  it("fetches one member, with the same visibility rules as the list", async () => {
    const { users, members, gymA } = h.world;
    const one = (user: string, member: string) => h.as(user).get(`/v1/gyms/${gymA}/members/${member}`);
    expect((await one(users.receptionA, members.A1)).body).toMatchObject({ id: members.A1, fullName: "Asha Member", hasAccount: true });
    expect((await one(users.trainerA1, members.A1)).status).toBe(200);
    expect((await one(users.trainerA1, members.A2)).status, "a trainer cannot open an unassigned member").toBe(404);
    expect((await one(users.memberA1, members.A1)).status).toBe(403);
    expect((await one(users.receptionA, members.B1)).status, "a member of another gym").toBe(404);
    expect((await one(users.ownerB, members.A1)).status).toBe(404);
    expect((await one(users.receptionA, "not-a-uuid")).status).toBe(400);
  });

  it("shows each role only what it may see", async () => {
    const { users } = h.world;
    expect(names((await h.as(users.ownerA).get(base())).body)).toHaveLength(3);
    expect(names((await h.as(users.trainerA1).get(base())).body)).toEqual(["Asha Member"]);
    expect(names((await h.as(users.trainerA2).get(base())).body)).toEqual([]);
    expect((await h.as(users.memberA1).get(base())).status).toBe(403);
    expect((await h.as(users.stranger).get(base())).status).toBe(404);
    expect((await h.as(users.ownerB).get(base())).status).toBe(404);
  });

  it("searches name, email, number and phone, treating wildcards as plain characters", async () => {
    const { users, members } = h.world;
    await h.as(users.receptionA).patch(`${base()}/${members.A2}`, { phone: "98765-43210", memberNumber: "W-9" });
    const find = async (query: string) => names((await h.as(users.receptionA).get(`${base()}?query=${encodeURIComponent(query)}`)).body);
    expect(await find("wendy")).toEqual(["Walk-in Wendy"]);
    expect(await find("BOTH@")).toEqual(["Both Person"]);
    expect(await find("w-9")).toEqual(["Walk-in Wendy"]);
    expect(await find("43210")).toEqual(["Walk-in Wendy"]);
    expect(await find("%")).toEqual([]);
    expect(await find("_")).toEqual([]);
    expect(await find("zzz")).toEqual([]);
  });

  it("filters by status and pages through a long roster without gaps or repeats", async () => {
    const { users } = h.world;
    for (let i = 0; i < 7; i++) await h.as(users.receptionA).post(base(), { fullName: `Extra ${String(i).padStart(2, "0")}` });
    await h.as(users.receptionA).patch(`${base()}/${h.world.members.A2}`, { status: "paused" });
    expect(names((await h.as(users.receptionA).get(`${base()}?status=paused`)).body)).toEqual(["Walk-in Wendy"]);

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: { body: { items: { fullName: string }[]; nextCursor: string | null } } = await h.as(users.receptionA).get(`${base()}?limit=3${cursor ? `&cursor=${cursor}` : ""}`);
      seen.push(...names(res.body));
      cursor = res.body.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(seen).toHaveLength(10);
    expect(new Set(seen).size).toBe(10);
    expect(seen).toEqual([...seen].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase())));
    expect(pages).toBe(4);
  });

  it("rejects a tampered page marker and absurd limits", async () => {
    const { users } = h.world;
    expect((await h.as(users.receptionA).get(`${base()}?cursor=garbage`)).status).toBe(400);
    expect((await h.as(users.receptionA).get(`${base()}?cursor=${Buffer.from(JSON.stringify(["x", "'; drop table core.gym; --"])).toString("base64url")}`)).status).toBe(400);
    expect((await h.as(users.receptionA).get(`${base()}?limit=0`)).status).toBe(400);
    expect((await h.as(users.receptionA).get(`${base()}?limit=101`)).status).toBe(400);
  });
});

describe.skipIf(!enabled)("inviting a member to the app", () => {
  it("emails a link addressed to the member, and renews it on a second invite", async () => {
    const { users, members } = h.world;
    const url = `${base()}/${members.A2}/invitation`;
    const first = await h.as(users.receptionA).post(url);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ emailSent: true, invitation: { kind: "member", email: "wendy@example.test", memberId: members.A2, status: "pending" } });
    expect(h.mail.sent[0]?.to).toBe("wendy@example.test");
    await h.as(users.receptionA).post(url);
    expect(Number((await h.owner.query("select count(*) as n from core.invitation where member_id = $1 and status = 'pending'", [members.A2])).rows[0].n)).toBe(1);
    expect(tokenFromMail(h.mail.sent[0]?.text ?? "")).not.toBe(tokenFromMail(h.mail.sent[1]?.text ?? ""));
    const list = await h.as(users.receptionA).get(base());
    expect(list.body.items.find((m: { id: string }) => m.id === members.A2).invitation).toBe("pending");
  });

  it("refuses when there is nothing to send to, or it makes no sense", async () => {
    const { users, members } = h.world;
    expect((await h.as(users.receptionA).post(`${base()}/${members.A1}/invitation`)).status, "already has an account").toBe(409);
    const noEmail = (await h.as(users.receptionA).post(base(), { fullName: "No Email" })).body.id;
    const missing = await h.as(users.receptionA).post(`${base()}/${noEmail}/invitation`);
    expect(missing.status).toBe(400);
    expect(missing.body.error.details.field).toBe("email");
    await h.owner.query("update core.member_membership set status = 'archived' where id = $1", [members.A2]);
    expect((await h.as(users.receptionA).post(`${base()}/${members.A2}/invitation`)).status).toBe(409);
    expect((await h.as(users.trainerA1).post(`${base()}/${members.A2}/invitation`)).status).toBe(403);
  });
});

const ROSTER = [
  "Name,Email,Phone,Member No,Start Date",
  "Ravi Kumar,ravi@example.test,9999900001,,01/01/2026",
  "Meena Iyer,meena@example.test,,M-77,2026-02-15",
  ",missing@example.test,,,",
  "Bad Email,not-an-email,,,",
  "Ravi Again,RAVI@example.test,,,",
  "Asha Member,asha@example.test,,,",
  "No Email Person,,,,",
].join("\n");

describe.skipIf(!enabled)("importing a roster", () => {
  it("previews what would happen to every row without writing anything", async () => {
    const { users } = h.world;
    const before = await memberCount();
    const res = await h.as(users.receptionA).post(`${base()}/import/preview`, { csv: ROSTER });
    expect(res.status).toBe(200);
    expect(res.body.rows.map((r: { line: number; outcome: string }) => [r.line, r.outcome])).toEqual([
      [2, "ok"],
      [3, "ok"],
      [4, "invalid"],
      [5, "invalid"],
      [6, "duplicate_in_file"],
      [7, "already_member"],
      [8, "ok"],
    ]);
    expect(res.body.summary).toEqual({ total: 7, ok: 3, skipped: 4 });
    expect(res.body.rows[2].data).toBeNull();
    expect(res.body.rows[2].problems).toContain("Name is missing.");
    expect(await memberCount()).toBe(before);
  });

  it("imports the good rows, numbers those without a number, and skips the rest", async () => {
    const { users } = h.world;
    const res = await h.as(users.receptionA).post(`${base()}/import`, { csv: ROSTER });
    expect(res.body).toEqual({ created: 3, skipped: 4, invited: 0, invitationEmailsFailed: 0, notInvited: 0 });
    const rows = (await h.owner.query("select full_name, member_number, status, start_date::text as start from core.member_membership where gym_id = $1 and full_name in ('Ravi Kumar','Meena Iyer','No Email Person') order by full_name", [h.world.gymA])).rows;
    expect(rows).toEqual([
      { full_name: "Meena Iyer", member_number: "M-77", status: "active", start: "2026-02-15" },
      { full_name: "No Email Person", member_number: "0002", status: "active", start: null },
      { full_name: "Ravi Kumar", member_number: "0001", status: "active", start: "2026-01-01" },
    ]);
    const again = await h.as(users.receptionA).post(`${base()}/import`, { csv: ROSTER });
    expect(again.body).toMatchObject({ created: 0, skipped: 7 });
    expect(Number((await h.owner.query("select count(*) as n from core.audit_event where action = 'member.imported'")).rows[0].n)).toBe(2);
  });

  it("can send invitations as part of the import, up to a limit, and says who was left out", async () => {
    const { users } = h.world;
    const csv = ["Name,Email", ...Array.from({ length: 105 }, (_, i) => `Bulk ${String(i).padStart(3, "0")},bulk${i}@example.test`)].join("\n");
    const res = await h.as(users.receptionA).post(`${base()}/import`, { csv, sendInvitations: true });
    expect(res.body).toEqual({ created: 105, skipped: 0, invited: 100, invitationEmailsFailed: 0, notInvited: 5 });
    expect(h.mail.sent).toHaveLength(100);
    expect(Number((await h.owner.query("select count(*) as n from core.invitation where gym_id = $1 and status = 'pending'", [h.world.gymA])).rows[0].n)).toBe(100);
  });

  it("keeps the members when invitation emails fail, and reports it", async () => {
    const { users } = h.world;
    h.mail.failing.value = true;
    const res = await h.as(users.receptionA).post(`${base()}/import`, { csv: "Name,Email\nSoon One,soon1@example.test\nSoon Two,soon2@example.test\n", sendInvitations: true });
    expect(res.body).toEqual({ created: 2, skipped: 0, invited: 0, invitationEmailsFailed: 2, notInvited: 0 });
  });

  it("is limited to the front desk and to files it can read", async () => {
    const { users } = h.world;
    for (const user of [users.trainerA1, users.memberA1]) expect((await h.as(user).post(`${base()}/import`, { csv: ROSTER })).status, user).toBe(403);
    expect((await h.as(users.ownerB).post(`${base()}/import/preview`, { csv: ROSTER })).status).toBe(404);
    const post = (csv: string) => h.as(users.receptionA).post(`${base()}/import/preview`, { csv });
    expect((await post("")).status).toBe(400);
    expect((await post("Email\nx@example.test\n")).status).toBe(400);
    expect((await post('Name\n"broken\n')).status).toBe(400);
    expect((await post("x".repeat(1_000_001))).status).toBe(400);
  });

  it("treats people with no email or number as repeats only when name and phone both match", async () => {
    const { users } = h.world;
    const csv = "Name,Phone\nWalk One,111\nwalk one,111\nWalk One,222\n";
    const preview = await h.as(users.receptionA).post(`${base()}/import/preview`, { csv });
    expect(preview.body.rows.map((r: { outcome: string }) => r.outcome)).toEqual(["ok", "duplicate_in_file", "ok"]);
    expect((await h.as(users.receptionA).post(`${base()}/import`, { csv })).body).toMatchObject({ created: 2, skipped: 1 });
    expect((await h.as(users.receptionA).post(`${base()}/import`, { csv })).body).toMatchObject({ created: 0, skipped: 3 });
  });
});
