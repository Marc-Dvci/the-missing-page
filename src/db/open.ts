/** Opens the archive's database: YugabyteDB, or any Postgres. */
import pg from 'pg';
import type { Query } from './ledger.ts';

export interface Database {
  query: Query;
  close: () => Promise<void>;
}

/** A visitor is waiting, so a database that doesn't answer is given up on soon. */
const WAIT = 4000;

/** One pool, for a server that stays up. Closing after a question gives nothing back: the pool stays open. */
export function pooled(connectionString: string): () => Promise<Database> {
  const pool = new pg.Pool({ connectionString, max: 4, connectionTimeoutMillis: WAIT, query_timeout: WAIT });
  // An idle connection that drops is replaced at the next question.
  pool.on('error', () => undefined);
  return async () => ({
    query: async (text, values) => (await pool.query(text, values)).rows,
    close: async () => undefined,
  });
}

/** One connection for one visitor: a Cloudflare worker cannot keep a socket from one request to the next. */
export function connecting(connectionString: string): () => Promise<Database> {
  return async () => {
    const client = new pg.Client({ connectionString, connectionTimeoutMillis: WAIT, query_timeout: WAIT });
    client.on('error', () => undefined);
    await client.connect();
    return {
      query: async (text, values) => (await client.query(text, values)).rows,
      close: () => client.end(),
    };
  };
}
