import { randomUUID } from "node:crypto";
import pg from "pg";
import { buildApp } from "../src/app.js";
import type { GoTrue } from "../src/auth/gotrue.js";
import { createDb, type Db } from "../src/db.js";
import { fakeGoTrue, fakeToken, fakeVerifier, recordingMailer, testConfig } from "./helpers.js";
import { buildWorld, type World } from "./world.js";

type App = Awaited<ReturnType<typeof buildApp>>;

export interface Harness {
  app: App;
  db: Db;
  owner: pg.Client;
  world: World;
  mail: ReturnType<typeof recordingMailer>;
  /** The API's clock, in milliseconds. Set it to a fixed moment to test the 30-second QR windows. */
  clock: { ms: number };
  goTrueCalls: { created: { email: string; password: string; userId: string }[]; deleted: string[] };
  /** Requests made as the given user (optionally with a verified email address in the token). */
  as(userId: string, email?: string): { get(url: string): Promise<R>; post(url: string, body?: unknown): Promise<R>; patch(url: string, body?: unknown): Promise<R>; put(url: string, body?: unknown): Promise<R> };
  anonymous: { get(url: string): Promise<R>; post(url: string, body?: unknown): Promise<R> };
  /** Raw response access, for headers. */
  raw(userId: string, url: string): Promise<{ status: number; headers: Record<string, unknown> }>;
  reset(): Promise<void>;
  close(): Promise<void>;
}
export interface R {
  status: number;
  body: any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export async function startHarness(goTrueOverrides: Partial<GoTrue> = {}): Promise<Harness> {
  const owner = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL as string });
  await owner.connect();
  const db = createDb({ connectionString: process.env.DATABASE_URL as string, maxConnections: 5 });
  const mail = recordingMailer();
  const goTrueCalls: Harness["goTrueCalls"] = { created: [], deleted: [] };
  const gotrue = fakeGoTrue({
    adminCreateUser: async (email, password) => {
      const userId = randomUUID();
      goTrueCalls.created.push({ email, password, userId });
      return { userId };
    },
    adminDeleteUser: async (userId) => void goTrueCalls.deleted.push(userId),
    passwordLogin: async (email) => ({ accessToken: "a.b.c", refreshToken: "refresh-token-x", expiresIn: 3600, expiresAt: 1_800_000_000, userId: randomUUID(), email }),
    ...goTrueOverrides,
  });
  const clock = { ms: Date.now() };
  const makeApp = () => buildApp({ config: testConfig({ PUBLIC_APP_URL: "http://dash.test" }), db, gotrue, verifier: fakeVerifier, mailer: mail.mailer, now: () => clock.ms });
  // A new app per test gives every test fresh rate-limit counters, so one test's requests never use up another's allowance.
  let app = await makeApp();

  const send = async (method: "GET" | "POST" | "PATCH" | "PUT", url: string, headers: Record<string, string>, body?: unknown): Promise<R> => {
    const response = await app.inject({ method, url, headers, ...(body === undefined ? {} : { payload: body as object }) });
    const parse = (): unknown => {
      if (response.body.length === 0) return null;
      try {
        return response.json();
      } catch {
        return response.body;
      }
    };
    return { status: response.statusCode, body: parse() };
  };
  const harness: Harness = {
    get app() {
      return app;
    },
    db,
    owner,
    world: await buildWorld(owner),
    mail,
    clock,
    goTrueCalls,
    as: (userId, email) => {
      const headers = { authorization: `Bearer ${fakeToken(userId, email)}` };
      return { get: (u) => send("GET", u, headers), post: (u, b) => send("POST", u, headers, b), patch: (u, b) => send("PATCH", u, headers, b), put: (u, b) => send("PUT", u, headers, b) };
    },
    anonymous: { get: (u) => send("GET", u, {}), post: (u, b) => send("POST", u, {}, b) },
    raw: async (userId, url) => {
      const response = await app.inject({ method: "GET", url, headers: { authorization: `Bearer ${fakeToken(userId)}` } });
      return { status: response.statusCode, headers: response.headers };
    },
    async reset() {
      await app.close();
      app = await makeApp();
      harness.world = await buildWorld(owner);
      mail.sent.length = 0;
      mail.failing.value = false;
      clock.ms = Date.now();
      goTrueCalls.created.length = 0;
      goTrueCalls.deleted.length = 0;
    },
    async close() {
      await app.close();
      await db.close();
      await owner.end();
    },
  };
  return harness;
}

/** Pulls the invitation token out of the link in a recorded email. */
export function tokenFromMail(text: string): string {
  const match = /\/invite\/([A-Za-z0-9_-]{43})/.exec(text);
  if (!match?.[1]) throw new Error("no invitation link in the email");
  return match[1];
}
export const world = (h: Harness): World => h.world;
