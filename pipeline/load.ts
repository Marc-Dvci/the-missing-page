/** Loads the 42,749 decisions into YugabyteDB. Safe to run again.
 *
 *   docker compose up -d --wait db && node pipeline/load.ts
 */
import { buildArchive } from '../src/core/archive.ts';
import { loadArchive } from '../src/db/load.ts';
import { loadDecisions } from './build.ts';
import { openDatabase, SCHEMA } from './database.ts';

const started = Date.now();
const { query, close } = await openDatabase();
for (const statement of SCHEMA.split(/;\s*$/m).filter((part) => part.trim())) await query(statement, []);
const decisions = loadDecisions();
await loadArchive(query, buildArchive(decisions), decisions);
const [counts] = await query(
  'SELECT (SELECT count(*) FROM decision) AS decisions, (SELECT count(*) FROM finding) AS findings, version()',
  [],
);
console.log(counts, `${((Date.now() - started) / 1000).toFixed(1)} s`);
await close();
