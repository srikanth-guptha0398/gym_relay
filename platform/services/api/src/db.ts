import pg from "pg";

/** The authenticated person on whose behalf a request runs. Always derived on the server, never taken from the client. */
export interface Actor {
  userId: string;
}

/** What a unit of work may do with the database: run parameterised statements, nothing else. */
export interface Queryable {
  query<Row extends pg.QueryResultRow = pg.QueryResultRow>(text: string, values?: unknown[]): Promise<pg.QueryResult<Row>>;
}

export interface Db {
  /** True when a trivial statement succeeds within a short deadline. Used by the readiness probe. */
  ping(): Promise<boolean>;
  /**
   * Runs `work` in one transaction whose database-side actor context is `actor`.
   *
   * The context is set with `set_config(..., is_local => true)`, so it exists only for this transaction and the
   * pooled connection carries nothing over to the next request. Row-level security policies read it through
   * `app.actor_id()`. With no context set, those policies see no rows.
   */
  withActor<T>(actor: Actor, work: (db: Queryable) => Promise<T>): Promise<T>;
  /**
   * Runs `work` in one transaction with no actor context, for the few steps that happen before anyone is signed in
   * (for example looking up an invitation by its token hash). Policies fail closed here, so only data that is
   * deliberately readable without an actor, or `security definer` functions written for this, is reachable.
   */
  withoutActor<T>(work: (db: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DbOptions {
  connectionString: string;
  /** Upper bound on pooled connections. Keep it well under the database's connection limit for this role. */
  maxConnections?: number;
  /** Per-statement deadline inside every transaction, so one slow query cannot hold a connection for long. */
  statementTimeoutMs?: number;
}

export function createDb(options: DbOptions): Db {
  const statementTimeoutMs = options.statementTimeoutMs ?? 5_000;
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.maxConnections ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 3_000,
  });
  // An idle client erroring (for example after a database restart) must not crash the process.
  pool.on("error", () => undefined);

  async function inTransaction<T>(actorId: string | null, work: (db: Queryable) => Promise<T>): Promise<T> {
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query("begin");
      // Transaction-local (is_local = true): both settings vanish at commit or rollback, so nothing is left on the pooled
      // connection for the next request. A null actor leaves the context unset, and policies then see no rows.
      await client.query("select set_config('statement_timeout', $1, true)", [String(statementTimeoutMs)]);
      if (actorId !== null) {
        await client.query("select set_config('app.actor_id', $1, true)", [actorId]);
      }
      const result = await work(client);
      await client.query("commit");
      return result;
    } catch (error) {
      try {
        await client.query("rollback");
      } catch {
        // The connection is in an unknown state; do not return it to the pool.
        discard = true;
      }
      throw error;
    } finally {
      client.release(discard);
    }
  }

  return {
    async ping() {
      try {
        const result = await pool.query("select 1 as ok");
        return result.rows[0]?.ok === 1;
      } catch {
        return false;
      }
    },

    async withActor(actor, work) {
      if (!UUID.test(actor.userId)) {
        throw new TypeError("actor.userId must be a UUID");
      }
      return inTransaction(actor.userId.toLowerCase(), work);
    },

    async withoutActor(work) {
      return inTransaction(null, work);
    },

    async close() {
      await pool.end();
    },
  };
}
