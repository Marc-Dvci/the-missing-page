/** Loads the 42,749 decisions into YugabyteDB. Safe to run again.
 *
 *   docker compose up -d --wait db && node pipeline/load.ts
 */
import { readFileSync } from 'node:fs';
import { buildArchive } from '../src/core/archive.ts';
import type { Weights } from '../src/core/weigh.ts';
import { loadArchive, loadWeights } from '../src/db/load.ts';
import { loadDecisions } from './build.ts';
import { openDatabase, SCHEMA } from './database.ts';

const started = Date.now();
const { query, close } = await openDatabase();
for (const statement of SCHEMA.split(/;\s*$/m).filter((part) => part.trim())) await query(statement, []);
const decisions = loadDecisions();
await loadArchive(query, buildArchive(decisions), decisions);
await loadWeights(query, JSON.parse(readFileSync('web/public/data/weights.json', 'utf8')) as Weights);
const [counts] = await query(
  'SELECT (SELECT count(*) FROM decision) AS decisions, (SELECT count(*) FROM finding) AS findings, (SELECT count(*) FROM weight) AS weights, version()',
  [],
);
console.log(counts, `${((Date.now() - started) / 1000).toFixed(1)} s`);
await close();
