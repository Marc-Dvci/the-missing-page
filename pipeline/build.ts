/** Counts the evidence into the files the app reads: `web/public/data/archive.json` and one summary per topic. */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { buildArchive, undocumented } from '../src/core/archive.ts';
import { groupByTopic, summarise } from '../src/core/card.ts';
import { type Decision, MEDICINE_KINDS } from '../src/core/evidence.ts';
import { packArchive } from '../src/core/store.ts';

const EVIDENCE = 'data/evidence.jsonl.gz';

export function loadDecisions(): Decision[] {
  return gunzipSync(readFileSync(EVIDENCE))
    .toString('utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Decision);
}

if (import.meta.main) {
  // A fresh extraction replaces the committed evidence; without one, the committed evidence is counted again.
  if (existsSync('raw/extracted.jsonl') && process.argv.includes('--fresh')) {
    const rows = readFileSync('raw/extracted.jsonl', 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Decision & { key: string });
    rows.sort((a, b) => a.year - b.year || a.key.localeCompare(b.key));
    writeFileSync(EVIDENCE, gzipSync(rows.map((row) => JSON.stringify(row)).join('\n'), { level: 9 }));
  }
  const decisions = loadDecisions();
  const archive = buildArchive(decisions);
  const lost = decisions.filter((decision) => decision.outcome === 'lost');
  const years = decisions.map((decision) => decision.year);
  const source = {
    decisions: decisions.length,
    won: decisions.length - lost.length,
    lost: lost.length,
    lostWithGap: lost.filter((decision) => undocumented(decision).some((kind) => !MEDICINE_KINDS.includes(kind)))
      .length,
    years: [Math.min(...years), Math.max(...years)] as [number, number],
  };
  writeFileSync('web/public/data/archive.json', JSON.stringify(packArchive(archive, source)));
  rmSync('web/public/data/topics', { recursive: true, force: true });
  mkdirSync('web/public/data/topics', { recursive: true });
  const grouped = groupByTopic(archive, decisions);
  for (const [id, list] of grouped)
    writeFileSync(`web/public/data/topics/${id}.json`, JSON.stringify(summarise(archive, id, list)));
  console.log(source, `${grouped.size} topics`);
}
