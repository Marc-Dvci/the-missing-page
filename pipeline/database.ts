/** Opens the archive's database. DATABASE_URL points to any YugabyteDB or Postgres; the default is `docker compose up db`. */
import { readFileSync } from 'node:fs';
import pg from 'pg';
import type { Query } from '../src/db/ledger.ts';

export const DATABASE_URL = process.env.DATABASE_URL ?? 'postgresql://yugabyte@127.0.0.1:5433/yugabyte';

export const SCHEMA = readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8');

export async function openDatabase(url = DATABASE_URL): Promise<{ query: Query; close: () => Promise<void> }> {
  const pool = new pg.Pool({ connectionString: url, max: 4 });
  const query: Query = async (text, values) => (await pool.query(text, values)).rows;
  await query('SELECT 1', []);
  return { query, close: () => pool.end() };
}
