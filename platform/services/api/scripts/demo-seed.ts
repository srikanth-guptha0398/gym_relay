// Creates a demo gym with an owner, a front-desk account and a few members, using the same steps a real gym goes through
// (operator creates the gym, the owner accepts the emailed link, adds members and invites them). Prints what to sign in with.
//   pnpm demo:seed                 (uses a fresh gym each run; add --name "My Gym" for a different name)
// Local development only. Never run against anything but the local stack.
import { randomUUID } from "node:crypto";
import pg from "pg";
import { loadConfig } from "../src/config.js";
import { createGym } from "../src/ops/createGym.js";
import { createSmtpMailer } from "../src/mail/mailer.js";

const config = loadConfig(process.env);
const api = process.env.DEMO_API_URL ?? `http://127.0.0.1:${config.PORT}`;
const name = process.argv.includes("--name") ? (process.argv[process.argv.indexOf("--name") + 1] ?? "Demo Gym") : "Demo Gym";
const run = randomUUID().slice(0, 6);
const password = "demo-password-123";
const ownerEmail = `owner-${run}@example.test`;
const deskEmail = `desk-${run}@example.test`;

async function call<T>(path: string, init: { method?: string; token?: string; body?: unknown } = {}): Promise<T> {
  const response = await fetch(`${api}${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path} -> ${response.status} ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}
const tokenOf = (text: string): string => /\/invite\/([A-Za-z0-9_-]{43})/.exec(text)?.[1] ?? "";

async function latestMail(to: string): Promise<string> {
  const box = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
  for (let i = 0; i < 40; i++) {
    const found = (await (await fetch(`${box}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)).json()) as { messages?: { ID: string }[] };
    const id = found.messages?.[0]?.ID;
    if (id) return ((await (await fetch(`${box}/api/v1/message/${id}`)).json()) as { Text: string }).Text;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`no email for ${to}`);
}

const owner = new pg.Client({ connectionString: process.env.OWNER_DATABASE_URL });
await owner.connect();
try {
  const created = await createGym(owner, { name, ownerEmail, publicAppUrl: config.PUBLIC_APP_URL }, createSmtpMailer(config.SMTP_URL, config.MAIL_FROM));
  const accepted = await call<{ session: { accessToken: string }; gymId: string }>("/v1/invitations/accept", { body: { token: created.inviteLink.slice(-43), password, displayName: "Olive Owner" } });
  const owned = accepted.session.accessToken;
  const gymId = accepted.gymId;
  await call(`/v1/gyms/${gymId}/theme`, { method: "PUT", token: owned, body: { primaryColor: "#FFB020" } });

  // Front desk account, so the dashboard can be shown signed in as reception.
  await call(`/v1/gyms/${gymId}/staff/invitations`, { token: owned, body: { email: deskEmail, role: "reception" } });
  await call("/v1/invitations/accept", { body: { token: tokenOf(await latestMail(deskEmail)), password, displayName: "Rhea Reception" } });

  const members = [
    { fullName: "Mia Member", email: `mia-${run}@example.test` },
    { fullName: "Ravi Kumar", email: `ravi-${run}@example.test` },
    { fullName: "Asha Rao", email: `asha-${run}@example.test` },
    { fullName: "Walk-in Wendy", email: "" },
  ];
  const ids: string[] = [];
  for (const m of members) ids.push((await call<{ id: string }>(`/v1/gyms/${gymId}/members`, { token: owned, body: m })).id);
  await call(`/v1/gyms/${gymId}/members/${ids[0]}/invitation`, { method: "POST", token: owned });
  const inviteLink = `${config.PUBLIC_APP_URL.replace(/\/+$/, "")}/invite/${tokenOf(await latestMail(members[0]?.email ?? ""))}`;

  const out = {
    gymId,
    gymName: name,
    password,
    owner: ownerEmail,
    reception: deskEmail,
    memberToInvite: { name: members[0]?.fullName, email: members[0]?.email, inviteLink, appLink: `gymrelay://invite?token=${inviteLink.slice(-43)}` },
    otherMembers: members.slice(1).map((m) => m.fullName),
    dashboard: config.PUBLIC_APP_URL,
    inbox: process.env.MAILPIT_URL ?? "http://127.0.0.1:54324",
  };
  process.stdout.write(JSON.stringify(out, null, 2) + "\n");
} finally {
  await owner.end();
}
