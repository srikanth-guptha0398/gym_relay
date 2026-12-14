import { randomUUID } from "node:crypto";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb, type Db } from "../src/db.js";

// Proves, against a real Postgres and the real restricted runtime role, the pattern every tenant table will use:
// a transaction-local actor context, row-level security that reads it, and no leakage between pooled requests.
// The tables are throwaway (schema rls_spike) and are dropped afterwards; production tables come with the identity milestone.
const apiUrl = process.env.DATABASE_URL;
const ownerUrl = process.env.OWNER_DATABASE_URL;
const enabled = Boolean(apiUrl && ownerUrl);

const gymA = randomUUID();
const gymB = randomUUID();
const u1 = randomUUID(); // member of gym A
const u2 = randomUUID(); // member of gym B
const u3 = randomUUID(); // member of both
const u4 = randomUUID(); // member of none

let owner: pg.Client;
const dbs: Db[] = [];
const newDb = (maxConnections: number, statementTimeoutMs?: number): Db => {
  const db = createDb({ connectionString: apiUrl as string, maxConnections, ...(statementTimeoutMs ? { statementTimeoutMs } : {}) });
  dbs.push(db);
  return db;
};
const countDocs = (db: Db, actor: string) =>
  db.withActor({ userId: actor }, async (q) => Number((await q.query("select count(*) as n from rls_spike.doc")).rows[0]?.n));

describe.skipIf(!enabled)("tenant isolation with the restricted role (needs the local Supabase database)", () => {
  beforeAll(async () => {
    owner = new pg.Client({ connectionString: ownerUrl as string });
    await owner.connect();
    await owner.query(`
      drop schema if exists rls_spike cascade;
      create schema rls_spike;
      create table rls_spike.membership (user_id uuid not null, gym_id uuid not null, primary key (user_id, gym_id));
      create table rls_spike.doc (id uuid primary key default gen_random_uuid(), gym_id uuid not null, body text not null);
      alter table rls_spike.membership enable row level security;
      alter table rls_spike.doc enable row level security;
      create policy own_memberships on rls_spike.membership for select to gymrelay_api using (user_id = app.actor_id());
      create policy gym_docs_read on rls_spike.doc for select to gymrelay_api
        using (gym_id in (select gym_id from rls_spike.membership where user_id = app.actor_id()));
      create policy gym_docs_write on rls_spike.doc for insert to gymrelay_api
        with check (gym_id in (select gym_id from rls_spike.membership where user_id = app.actor_id()));
      grant usage on schema rls_spike to gymrelay_api;
      grant select on rls_spike.membership to gymrelay_api;
      grant select, insert on rls_spike.doc to gymrelay_api;
    `);
    await owner.query("insert into rls_spike.membership (user_id, gym_id) values ($1,$2), ($3,$4), ($5,$2), ($5,$4)", [u1, gymA, u2, gymB, u3]);
    await owner.query("insert into rls_spike.doc (gym_id, body) values ($1,'a1'), ($1,'a2'), ($2,'b1')", [gymA, gymB]);
  });

  afterAll(async () => {
    await Promise.all(dbs.map((db) => db.close()));
    await owner?.query("drop schema if exists rls_spike cascade");
    await owner?.end();
  });

  it("connects as a role that is neither superuser nor able to bypass row-level security", async () => {
    const row = await newDb(1).withActor({ userId: u1 }, async (q) => (await q.query("select current_user as who, rolsuper, rolbypassrls from pg_roles where rolname = current_user")).rows[0]);
    expect(row).toEqual({ who: "gymrelay_api", rolsuper: false, rolbypassrls: false });
  });

  it("sanity: the data is really all there; only the policies limit what the API role sees", async () => {
    expect(Number((await owner.query("select count(*) as n from rls_spike.doc")).rows[0].n)).toBe(3);
  });

  it("shows each person only their own gyms' rows", async () => {
    const db = newDb(2);
    expect(await countDocs(db, u1)).toBe(2);
    expect(await countDocs(db, u2)).toBe(1);
    expect(await countDocs(db, u3)).toBe(3);
  });

  it("shows nothing to a person with no membership", async () => {
    expect(await countDocs(newDb(1), u4)).toBe(0);
  });

  it("fails closed: a connection with no actor context sees no rows at all", async () => {
    const raw = new pg.Client({ connectionString: apiUrl as string });
    await raw.connect();
    try {
      expect(Number((await raw.query("select count(*) as n from rls_spike.doc")).rows[0].n)).toBe(0);
      expect(Number((await raw.query("select count(*) as n from rls_spike.membership")).rows[0].n)).toBe(0);
    } finally {
      await raw.end();
    }
  });

  it("withoutActor sees nothing either", async () => {
    const n = await newDb(1).withoutActor(async (q) => Number((await q.query("select count(*) as n from rls_spike.doc")).rows[0]?.n));
    expect(n).toBe(0);
  });

  it("leaves no actor context on the pooled connection after a request (single connection, reused)", async () => {
    const db = newDb(1);
    expect(await countDocs(db, u3)).toBe(3);
    const afterwards = await db.withoutActor(async (q) => {
      const setting = (await q.query("select current_setting('app.actor_id', true) as v")).rows[0]?.v as string | null;
      const visible = Number((await q.query("select count(*) as n from rls_spike.doc")).rows[0]?.n);
      return { setting: setting ?? "", visible };
    });
    expect(afterwards).toEqual({ setting: "", visible: 0 });
  });

  it("rolls back on error and still leaves no context behind", async () => {
    const db = newDb(1);
    await expect(
      db.withActor({ userId: u1 }, async (q) => {
        await q.query("insert into rls_spike.doc (gym_id, body) values ($1, 'should-not-persist')", [gymA]);
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    const after = await db.withoutActor(async (q) => (await q.query("select current_setting('app.actor_id', true) as v")).rows[0]?.v as string | null);
    expect(after ?? "").toBe("");
    expect(Number((await owner.query("select count(*) as n from rls_spike.doc where body = 'should-not-persist'")).rows[0].n)).toBe(0);
  });

  it("never mixes actors across concurrent requests sharing a small pool", async () => {
    const db = newDb(3);
    const jobs = Array.from({ length: 60 }, (_, i) => {
      const actor = [u1, u2, u4][i % 3] as string;
      const expected = [2, 1, 0][i % 3] as number;
      return db
        .withActor({ userId: actor }, async (q) => {
          await q.query("select pg_sleep(0.01)");
          return Number((await q.query("select count(*) as n from rls_spike.doc")).rows[0]?.n);
        })
        .then((n) => ({ n, expected }));
    });
    for (const { n, expected } of await Promise.all(jobs)) expect(n).toBe(expected);
  });

  it("lets a member add a row to their own gym only", async () => {
    const db = newDb(2);
    await db.withActor({ userId: u1 }, (q) => q.query("insert into rls_spike.doc (gym_id, body) values ($1, 'own-gym')", [gymA]));
    await expect(
      db.withActor({ userId: u1 }, (q) => q.query("insert into rls_spike.doc (gym_id, body) values ($1, 'other-gym')", [gymB])),
    ).rejects.toMatchObject({ code: "42501" });
    await expect(
      db.withActor({ userId: u4 }, (q) => q.query("insert into rls_spike.doc (gym_id, body) values ($1, 'stranger')", [gymA])),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("rejects an actor id that is not a UUID before touching the database", async () => {
    const db = newDb(1);
    for (const bad of ["", "x", "'; drop table rls_spike.doc; --", `${u1} or true`, u1.slice(1)]) {
      await expect(db.withActor({ userId: bad }, async () => 1)).rejects.toThrow(TypeError);
    }
    expect(await countDocs(db, u1)).toBeGreaterThan(0);
  });

  it("accepts an upper-case UUID as the same person", async () => {
    expect(await countDocs(newDb(1), u2.toUpperCase())).toBe(1);
  });

  it("applies the statement timeout inside the transaction", async () => {
    const db = newDb(1, 300);
    await expect(db.withActor({ userId: u1 }, (q) => q.query("select pg_sleep(2)"))).rejects.toMatchObject({ code: "57014" });
    expect(await countDocs(db, u1)).toBeGreaterThan(0);
  });
});
