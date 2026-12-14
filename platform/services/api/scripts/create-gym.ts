// Platform operator command: create a gym and invite its first owner.
//   pnpm gym:create --name "Iron Works" --owner-email owner@example.com [--timezone Asia/Kolkata]
// Uses the database OWNER connection (OWNER_DATABASE_URL), prints the invitation link, and emails it when mail is configured.
import pg from "pg";
import { loadConfig } from "../src/config.js";
import { createSmtpMailer } from "../src/mail/mailer.js";
import { createGym } from "../src/ops/createGym.js";

const args = new Map<string, string>();
// pnpm puts a lone "--" before the arguments it forwards; it carries no meaning here.
const argv = process.argv.slice(2).filter((a) => a !== "--");
for (let i = 0; i < argv.length; i += 2) {
  const key = argv[i];
  const value = argv[i + 1];
  if (key?.startsWith("--") && value !== undefined) args.set(key.slice(2), value);
}
const name = args.get("name");
const ownerEmail = args.get("owner-email");
if (!name || !ownerEmail) {
  process.stderr.write('Usage: pnpm gym:create --name "Iron Works" --owner-email owner@example.com [--timezone Asia/Kolkata]\n');
  process.exit(1);
}
const config = loadConfig(process.env);
const ownerUrl = process.env.OWNER_DATABASE_URL;
if (!ownerUrl) {
  process.stderr.write("Set OWNER_DATABASE_URL (see .env.example).\n");
  process.exit(1);
}
const client = new pg.Client({ connectionString: ownerUrl });
await client.connect();
try {
  const timezone = args.get("timezone");
  const result = await createGym(client, { name, ownerEmail, publicAppUrl: config.PUBLIC_APP_URL, ...(timezone ? { timezone } : {}) }, createSmtpMailer(config.SMTP_URL, config.MAIL_FROM));
  process.stdout.write(`Gym created: ${result.gymId}\nInvitation link (valid until ${result.expiresAt.toISOString().slice(0, 10)}):\n${result.inviteLink}\nEmail ${result.emailSent ? "sent" : "NOT sent (use the link above)"}.\n`);
} finally {
  await client.end();
}
