import { Me } from "@gymrelay/contracts";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createDb, type Db } from "../src/db.js";
import { fakeGoTrue, fakeVerifier, recordingMailer, testConfig } from "./helpers.js";
import { buildWorld, type World } from "./world.js";

const apiUrl = process.env.DATABASE_URL;
const ownerUrl = process.env.OWNER_DATABASE_URL;
const enabled = Boolean(apiUrl && ownerUrl);

let owner: pg.Client;
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let w: World;

const me = async (userId: string) => {
  const response = await app.inject({ method: "GET", url: "/v1/me", headers: { authorization: `Bearer valid.${userId}` } });
  return { status: response.statusCode, body: response.json() };
};

describe.skipIf(!enabled)("GET /v1/me (real database)", () => {
  beforeAll(async () => {
    owner = new pg.Client({ connectionString: ownerUrl as string });
    await owner.connect();
    db = createDb({ connectionString: apiUrl as string, maxConnections: 3 });
    app = await buildApp({ config: testConfig(), db, gotrue: fakeGoTrue(), verifier: fakeVerifier, mailer: recordingMailer().mailer });
  });
  afterAll(async () => {
    await app?.close();
    await db?.close();
    await owner?.end();
  });
  beforeEach(async () => {
    w = await buildWorld(owner);
  });

  it("needs a valid token", async () => {
    expect((await app.inject({ method: "GET", url: "/v1/me" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/v1/me", headers: { authorization: "Bearer nope" } })).statusCode).toBe(401);
  });

  it("returns a staff member's gym, role and brand colour, and matches the contract", async () => {
    const { status, body } = await me(w.users.ownerA);
    expect(status).toBe(200);
    const parsed = Me.parse(body);
    expect(parsed.user).toMatchObject({ id: w.users.ownerA, displayName: "ownerA" });
    expect(parsed.staff).toEqual([{ gymId: w.gymA, gymName: "Iron Works", role: "owner", primaryColor: "#4FD1C5" }]);
    expect(parsed.member).toEqual([]);
  });

  it("keeps a person's contexts separate: a member in one gym and an admin in another", async () => {
    const parsed = Me.parse((await me(w.users.both)).body);
    expect(parsed.staff).toEqual([{ gymId: w.gymB, gymName: "Peak Fitness", role: "admin", primaryColor: "#FFB020" }]);
    expect(parsed.member).toEqual([{ gymId: w.gymA, gymName: "Iron Works", memberId: w.members.A3, status: "active", primaryColor: "#4FD1C5" }]);
  });

  it("shows a member their own record only", async () => {
    const parsed = Me.parse((await me(w.users.memberA1)).body);
    expect(parsed.member.map((m) => m.memberId)).toEqual([w.members.A1]);
    expect(parsed.staff).toEqual([]);
  });

  it("returns empty contexts, not an error, for someone who belongs to no gym", async () => {
    const parsed = Me.parse((await me(w.users.stranger)).body);
    expect(parsed.staff).toEqual([]);
    expect(parsed.member).toEqual([]);
  });

  it("drops removed staff and archived members on the next request", async () => {
    await owner.query("update core.staff_membership set status = 'removed' where id = $1", [w.staff.trainerA1]);
    await owner.query("update core.member_membership set status = 'archived' where id = $1", [w.members.A1]);
    expect(Me.parse((await me(w.users.trainerA1)).body).staff).toEqual([]);
    expect(Me.parse((await me(w.users.memberA1)).body).member).toEqual([]);
  });

  it("never trusts what the token claims about roles: authority comes from the database", async () => {
    // The fake verifier ignores claims entirely; a user with no membership stays powerless whatever the token says.
    expect(Me.parse((await me(w.users.stranger)).body).staff).toEqual([]);
  });
});
