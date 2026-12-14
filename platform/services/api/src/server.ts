import { buildApp } from "./app.js";
import { createGoTrue } from "./auth/gotrue.js";
import { createTokenVerifier, publishedKeys } from "./auth/tokens.js";
import { issuerOf, loadConfig } from "./config.js";
import { createDb } from "./db.js";
import { createSmtpMailer } from "./mail/mailer.js";

const config = loadConfig(process.env);
const db = createDb({ connectionString: config.DATABASE_URL });
const gotrue = createGoTrue({ baseUrl: config.SUPABASE_URL, publishableKey: config.SUPABASE_PUBLISHABLE_KEY, secretKey: config.SUPABASE_SECRET_KEY });
const verifier = createTokenVerifier({ issuer: issuerOf(config), audience: "authenticated", keys: publishedKeys(config.SUPABASE_URL) });
const mailer = createSmtpMailer(config.SMTP_URL, config.MAIL_FROM);
const app = await buildApp({ config, db, gotrue, verifier, mailer });

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  app.log.info({ signal }, "shutting down");
  try {
    await app.close();
    await db.close();
    process.exit(0);
  } catch (error) {
    app.log.error({ err: error }, "error during shutdown");
    process.exit(1);
  }
}
process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));

await app.listen({ host: config.HOST, port: config.PORT });
