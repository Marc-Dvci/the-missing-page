/**
 * Runs one patient's case through the six agents and saves what happened for the web page.
 *
 *   node --env-file=.env pipeline/run.ts ruth             asks before the lesson is shared
 *   ... --share      the patient said yes            ... --private    the patient said no
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { runCase } from '../src/agents/run.ts';
import { readTraces } from '../src/agents/traces.ts';
import type { TopicSummary } from '../src/core/card.ts';
import { type PackedArchive, unpackArchive } from '../src/core/store.ts';
import { Ledger } from '../src/db/ledger.ts';
import { usage } from '../src/llm/client.ts';
import { readCase } from './cases.ts';
import { openDatabase } from './database.ts';
import { openMeko, packsOf } from './meko.ts';

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    share: { type: 'boolean', default: false },
    private: { type: 'boolean', default: false },
    out: { type: 'string', default: 'web/public/data/runs' },
    model: { type: 'string', default: 'deepseek-v4.1-flash-1214' },
  },
});
const id = positionals[0] ?? 'ruth';

const DATA = 'web/public/data';
const archive = unpackArchive(JSON.parse(readFileSync(`${DATA}/archive.json`, 'utf8')) as PackedArchive);
const summaries = {
  get: (topic: string): TopicSummary => JSON.parse(readFileSync(`${DATA}/topics/${topic}.json`, 'utf8')),
};

async function ask(lesson: string): Promise<boolean> {
  if (args.share || args.private) return args.share;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question(`\nShare this lesson with every patient?\n  ${lesson}\n[y/N] `);
  terminal.close();
  return /^y/i.test(answer);
}

const meko = openMeko();
const packs = packsOf(id);
const database = await openDatabase();
const run = await runCase(readCase(id), {
  meko,
  packs,
  archive,
  ledger: new Ledger(database.query),
  summaries,
  model: args.model,
  share: ask,
  say: (line) => console.log(line),
});
await database.close();
const silent = await readTraces(meko, packs, run.steps);
if (silent > 0) console.log(`${silent} steps have no trace yet: run it again later`);
mkdirSync(args.out, { recursive: true });
writeFileSync(`${args.out}/${id}.json`, `${JSON.stringify(run, null, 1)}\n`);
for (const step of run.steps)
  console.log(
    `\n[${step.agent}] ${step.summary}\n  ${step.calls.map((call) => `${call.tool}${call.quality ? ` (${call.quality})` : ''} ${call.ms} ms`).join(', ')}`,
  );
console.log('\n', usage, meko.budget.used);
