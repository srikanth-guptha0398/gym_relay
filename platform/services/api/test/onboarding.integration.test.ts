import { randomUUID } from "node:crypto";
import { Me } from "@gymrelay/contracts";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { createGoTrue, type GoTrue } from "../src/auth/gotrue.js";
import { createTokenVerifier, publishedKeys } from "../src/auth/tokens.js";
import { issuerOf, loadConfig } from "../src/config.js";
import { createDb, type Db } from "../src/db.js";
import { createSmtpMailer } from "../src/mail/mailer.js";
import { createGym } from "../src/ops/createGym.js";

// The first-day story with nothing faked: the operator creates a gym, the owner accepts by email and sets up the gym, adds a
// member, the member accepts by email, and both see the right thing. Real sign-in service, real email, real database.
const env = process.env;
const enabled = Boolean(env.SUPABASE_SECRET_KEY && env.DATABASE_URL && env.OWNER_DATABASE_URL && env.QR_MASTER_KEY && env.SMTP_URL);
const inbox = env.MAILPIT_URL ?? "http://127.0.0.1:54324";

let app: Awaited<ReturnType<typeof buildApp>>;
let db: Db;
let owner: pg.Client;
let gotrue: GoTrue;
let gymId = "";
const accounts: string[] = [];

async function mailTo(email: string): Promise<string> {
  for (let attempt = 0; attempt < 24; attempt++) {
    const found = (await (await fetch(`${inbox}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as { messages?: { ID: string }[] };
    const first = found.messages?.[0];
    if (first) return ((await (await fetch(`${inbox}/api/v1/message/${first.ID}`)).json()) as { Text: string }).Text;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no email arrived for ${email}`);
}
const tokenIn = (text: string): string => /\/invite\/([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? "";
const bearer = (accessToken: string) => ({ authorization: `Bearer ${accessToken}` });

describe.skipIf(!enabled)("first day, end to end, with real services", () => {
  beforeAll(async () => {
    const config = loadConfig({ ...env, NODE_ENV: "test", LOG_LEVEL: "silent" });
    owner = new pg.Client({ connectionString: env.OWNER_DATABASE_URL as string });
    await owner.connect();
    gotrue = createGoTrue({ baseUrl: config.SUPABASE_URL, publishableKey: config.SUPABASE_PUBLISHABLE_KEY, secretKey: config.SUPABASE_SECRET_KEY });
    db = createDb({ connectionString: config.DATABASE_URL, maxConnections: 4 });
    app = await buildApp({
      config,
      db,
      gotrue,
      verifier: createTokenVerifier({ issuer: issuerOf(config), audience: "authenticated", keys: publishedKeys(config.SUPABASE_URL) }),
      mailer: createSmtpMailer(config.SMTP_URL, config.MAIL_FROM),
    });
  });
  afterAll(async () => {
    for (const id of accounts) await gotrue?.adminDeleteUser(id).catch(() => undefined);
    if (gymId) await owner?.query("delete from core.gym where id = $1", [gymId]);
    if (accounts.length > 0) await owner?.query("delete from core.user_profile where user_id = any($1::uuid[])", [accounts]);
    await app?.close();
    await db?.close();
    await owner?.end();
  });

  it("runs the whole story", async () => {
    const run = randomUUID().slice(0, 8);
    const ownerEmail = `owner-${run}@example.test`;
    const memberEmail = `member-${run}@example.test`;
    const password = "a-long-test-password-1";
    const config = loadConfig({ ...env, NODE_ENV: "test" });

    // 1. The platform operator creates the gym; the owner receives an invitation email.
    const created = await createGym(owner, { name: `Demo Gym ${run}`, ownerEmail, publicAppUrl: config.PUBLIC_APP_URL }, createSmtpMailer(config.SMTP_URL, config.MAIL_FROM));
    gymId = created.gymId;
    expect(created.emailSent).toBe(true);
    const ownerMail = await mailTo(ownerEmail);
    expect(ownerMail).toContain(`Demo Gym ${run}`);
    const ownerToken = tokenIn(ownerMail);
    expect(created.inviteLink.endsWith(ownerToken)).toBe(true);

    // 2. The page behind the link can show the gym; the owner accepts and is signed in.
    const look = await app.inject({ method: "GET", url: `/v1/invitations/lookup?token=${ownerToken}` });
    expect(look.json()).toMatchObject({ status: "pending", kind: "staff", staffRole: "owner", gymName: `Demo Gym ${run}` });
    const accepted = await app.inject({ method: "POST", url: "/v1/invitations/accept", payload: { token: ownerToken, password, displayName: "Olive Owner" } });
    expect(accepted.statusCode).toBe(200);
    const ownerSession = accepted.json().session as { accessToken: string };
    expect(ownerSession.accessToken).toBeTruthy();

    // 3. The signed-in owner sees their gym, with the real token checked against the published keys.
    const ownerMe = Me.parse((await app.inject({ method: "GET", url: "/v1/me", headers: bearer(ownerSession.accessToken) })).json());
    accounts.push(ownerMe.user.id);
    expect(ownerMe.user.displayName).toBe("Olive Owner");
    expect(ownerMe.staff).toMatchObject([{ gymId, role: "owner", gymName: `Demo Gym ${run}` }]);

    // 4. The owner brands the gym, adds a member and invites them.
    const theme = await app.inject({ method: "PUT", url: `/v1/gyms/${gymId}/theme`, headers: bearer(ownerSession.accessToken), payload: { primaryColor: "#FFB020" } });
    expect(theme.statusCode).toBe(200);
    const member = await app.inject({ method: "POST", url: `/v1/gyms/${gymId}/members`, headers: bearer(ownerSession.accessToken), payload: { fullName: "Mia Member", email: memberEmail } });
    expect(member.statusCode).toBe(201);
    const invite = await app.inject({ method: "POST", url: `/v1/gyms/${gymId}/members/${member.json().id}/invitation`, headers: bearer(ownerSession.accessToken) });
    expect(invite.json().emailSent).toBe(true);

    // 5. The member accepts from the email, and sees the gym in its brand colour, as a member and not as staff.
    const memberToken = tokenIn(await mailTo(memberEmail));
    const memberAccepted = await app.inject({ method: "POST", url: "/v1/invitations/accept", payload: { token: memberToken, password, displayName: "Mia" } });
    expect(memberAccepted.statusCode).toBe(200);
    const memberSession = memberAccepted.json().session as { accessToken: string };
    const memberMe = Me.parse((await app.inject({ method: "GET", url: "/v1/me", headers: bearer(memberSession.accessToken) })).json());
    accounts.push(memberMe.user.id);
    expect(memberMe.staff).toEqual([]);
    expect(memberMe.member).toMatchObject([{ gymId, status: "active", primaryColor: "#FFB020" }]);

    // 6. The member cannot use the staff side of the API; the owner sees the member as having an account.
    const asMember = bearer(memberSession.accessToken);
    expect((await app.inject({ method: "GET", url: `/v1/gyms/${gymId}/members`, headers: asMember })).statusCode).toBe(403);
    expect((await app.inject({ method: "PUT", url: `/v1/gyms/${gymId}/theme`, headers: asMember, payload: { primaryColor: "#112233" } })).statusCode).toBe(403);
    const roster = await app.inject({ method: "GET", url: `/v1/gyms/${gymId}/members`, headers: bearer(ownerSession.accessToken) });
    expect(roster.json().items).toMatchObject([{ fullName: "Mia Member", hasAccount: true, invitation: "accepted" }]);

    // 7. The links are single-use, and the member can now sign in normally.
    expect((await app.inject({ method: "POST", url: "/v1/invitations/accept", payload: { token: memberToken, password, displayName: "Again" } })).statusCode).toBe(409);
    expect((await app.inject({ method: "POST", url: "/v1/auth/login", payload: { email: memberEmail, password } })).statusCode).toBe(200);
  });
});
