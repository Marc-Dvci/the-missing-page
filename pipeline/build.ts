/**
 * Counts the evidence into the files the app reads: `web/public/data/archive.json`, one summary per topic, and in
 * `weights.json` what the lost appeals teach about fitting a count to a patient.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { buildArchive } from '../src/core/archive.ts';
import { groupByTopic, summarise } from '../src/core/card.ts';
import { type Decision, type Fix, type Gap, MEDICINE_KINDS } from '../src/core/evidence.ts';
import { packArchive, packIndex } from '../src/core/store.ts';
import { learnWeights, rowsUntil } from '../src/core/train.ts';
import type { Settled } from './steps.ts';

const EVIDENCE = 'data/evidence.jsonl.gz';
/** What `steps.ts` found settled in the decisions, and what `fixable.ts` says could have answered them. */
const STEPS = 'data/steps.json.gz';
const FIXABLE = 'data/fixable.json.gz';

/** `fixable.ts` read every appeal lost since then. */
const RECENT = 2021;

const unpack = (path: string): string => gunzipSync(readFileSync(path)).toString('utf8');

/** The evidence as it was first read. */
export function loadEvidence(): Decision[] {
  return unpack(EVIDENCE)
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Decision);
}

/** The evidence with every "not shown" settled where the decision itself settles it. */
export function loadDecisions(): Decision[] {
  const settled = JSON.parse(unpack(STEPS)) as Record<string, Settled>;
  const fixes = existsSync(FIXABLE)
    ? (JSON.parse(unpack(FIXABLE)) as Record<string, Partial<Record<string, Fix>>>)
    : {};
  return loadEvidence().map((decision) => {
    const known = settled[decision.key] ?? {};
    const fixed = fixes[decision.key] ?? {};
    const missing = decision.missing.map((gap): Gap => {
      if (gap.reason !== 'undocumented') return gap;
      const [status] = known[gap.kind] ?? [];
      if (status === 'contradicted') return { ...gap, reason: 'not_met' };
      const fix = fixed[gap.kind] ?? (status === 'not_done' ? 'step' : undefined);
      return fix ? { ...gap, fix } : gap;
    });
    return { ...decision, missing };
  });
}

if (import.meta.main) {
  // A fresh extraction replaces the committed evidence; without one, the committed evidence is counted again.
  if (existsSync('raw/extracted.jsonl') && process.argv.includes('--fresh')) {
    const rows = readFileSync('raw/extracted.jsonl', 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Decision);
    rows.sort((a, b) => a.year - b.year || a.key.localeCompare(b.key));
    writeFileSync(EVIDENCE, gzipSync(rows.map((row) => JSON.stringify(row)).join('\n'), { level: 9 }));
  }
  const decisions = loadDecisions();
  const archive = buildArchive(decisions);
  const lost = decisions.filter((decision) => decision.outcome === 'lost');
  const recent = lost.filter((decision) => decision.year >= RECENT);
  const named = (decision: Decision, fix?: Fix) =>
    decision.missing.some(
      (gap) => gap.reason === 'undocumented' && !MEDICINE_KINDS.includes(gap.kind) && (!fix || gap.fix === fix),
    );
  const years = decisions.map((decision) => decision.year);
  const source = {
    decisions: decisions.length,
    won: decisions.length - lost.length,
    lost: lost.length,
    lostWithGap: lost.filter((decision) => named(decision)).length,
    // The appeals lost since 2021, those that named something missing, and those a document could have answered.
    recent: {
      from: RECENT,
      lost: recent.length,
      withGap: recent.filter((decision) => named(decision)).length,
      fixable: recent.filter((decision) => named(decision, 'document')).length,
    },
    years: [Math.min(...years), Math.max(...years)] as [number, number],
  };
  writeFileSync('web/public/data/archive.json', JSON.stringify(packArchive(archive, source)));
  writeFileSync('web/public/data/names.json', JSON.stringify(packIndex(archive)));
  const weights = learnWeights(rowsUntil(decisions, source.years[1]), archive);
  writeFileSync('web/public/data/weights.json', JSON.stringify(weights));
  rmSync('web/public/data/topics', { recursive: true, force: true });
  mkdirSync('web/public/data/topics', { recursive: true });
  const grouped = groupByTopic(archive, decisions);
  for (const [id, list] of grouped)
    writeFileSync(`web/public/data/topics/${id}.json`, JSON.stringify(summarise(archive, id, list)));
  console.log(source, `${grouped.size} topics`);
}
