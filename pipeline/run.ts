/**
 * Runs one patient's case through the six agents and saves what happened for the web page.
 *
 *   node --env-file=.env pipeline/run.ts ruth             asks before the lesson is shared
 *   ... --share      the patient said yes            ... --private    the patient said no
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { type CaseFile, runCase } from '../src/agents/run.ts';
import { readTraces } from '../src/agents/traces.ts';
import type { TopicSummary } from '../src/core/card.ts';
import { type PackedArchive, unpackArchive } from '../src/core/store.ts';
import { Ledger } from '../src/db/ledger.ts';
import { usage } from '../src/llm/client.ts';
import type { PackName } from '../src/meko/client.ts';
import { openDatabase } from './database.ts';
import { openMeko, packIds } from './meko.ts';

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    share: { type: 'boolean', default: false },
    private: { type: 'boolean', default: false },
    rehearse: { type: 'string' },
    model: { type: 'string', default: 'qwen4-max' },
  },
});
const id = positionals[0] ?? 'ruth';
const folder = `data/cases/${id}`;

export function readCase(path: string): CaseFile {
  const file = JSON.parse(readFileSync(`${path}/case.json`, 'utf8'));
  const open = (page: { file: string }) => ({
    ...page,
    id: page.file.replace(/^.*\//, '').replace(/\.md$/, ''),
    text: readFileSync(`${path}/${page.file}`, 'utf8').trim(),
  });
  return { ...file, pages: file.pages.map(open), clinicPages: file.clinicPages.map(open) };
}

const DATA = 'web/public/data';
const archive = unpackArchive(JSON.parse(readFileSync(`${DATA}/archive.json`, 'utf8')) as PackedArchive);
const summaries = {
  get: (topic: string): TopicSummary => JSON.parse(readFileSync(`${DATA}/topics/${topic}.json`, 'utf8')),
} as unknown as ReadonlyMap<string, TopicSummary>;

async function ask(lesson: string): Promise<boolean> {
  if (args.share || args.private) return args.share;
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await terminal.question(`\nShare this lesson with every patient?\n  ${lesson}\n[y/N] `);
  terminal.close();
  return /^y/i.test(answer);
}

const meko = openMeko();
const packs = args.rehearse
  ? (Object.fromEntries(
      ['decisions', 'patient', 'next-patient', 'clinic'].map((name) => [name, args.rehearse]),
    ) as Record<PackName, string>)
  : packIds();
const database = await openDatabase();
const run = await runCase(readCase(folder), {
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
if (silent > 0) console.log(`${silent} steps have no trace yet: run pipeline/traces.ts later`);
const out = args.rehearse ? 'raw/rehearsal' : `${DATA}/runs`;
mkdirSync(out, { recursive: true });
writeFileSync(`${out}/${id}.json`, `${JSON.stringify(run, null, 1)}\n`);
for (const step of run.steps)
  console.log(
    `\n[${step.agent}] ${step.summary}\n  ${step.calls.map((call) => `${call.tool}${call.quality ? ` (${call.quality})` : ''} ${call.ms} ms`).join(', ')}`,
  );
console.log('\n', usage, meko.budget.used);
