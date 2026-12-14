// Sets the password of the restricted API database role (created, without a password, by the foundation migration).
// Local development only: reads OWNER_DATABASE_URL and GYMRELAY_API_DB_PASSWORD from the environment and prints neither.
import pg from "pg";

const ownerUrl = process.env.OWNER_DATABASE_URL;
const password = process.env.GYMRELAY_API_DB_PASSWORD;
if (!ownerUrl || !password) {
  process.stderr.write("Set OWNER_DATABASE_URL and GYMRELAY_API_DB_PASSWORD (see .env.example).\n");
  process.exit(1);
}

const client = new pg.Client({ connectionString: ownerUrl });
await client.connect();
try {
  const exists = await client.query("select 1 from pg_roles where rolname = 'gymrelay_api'");
  if (exists.rowCount === 0) {
    process.stderr.write("Role gymrelay_api does not exist. Apply the migrations first (pnpm db:reset).\n");
    process.exit(1);
  }
  const statement = await client.query("select format('alter role gymrelay_api password %L', $1::text) as sql", [password]);
  await client.query(statement.rows[0].sql);
  process.stdout.write("Password set for role gymrelay_api.\n");
} finally {
  await client.end();
}
