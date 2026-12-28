/**
 * Can the memory name the document a reviewer said was missing? Tested on appeals lost from 2024 on where a document
 * could have answered, with a memory that stops at the end of 2023. Settings were chosen on 2021 to 2023 only.
 *
 *   npm run evaluate      scores the recorded answers and counts the rest again. No key, no network
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  archiveUntil,
  byAgents,
  byCounting,
  byHabit,
  type Case,
  casesFrom,
  type Score,
  score,
} from '../src/core/evaluate.ts';
import { type EvidenceKind, isEvidenceKind } from '../src/core/evidence.ts';
import { FIRST, learnWeights, rowsUntil } from '../src/core/train.ts';
import { loadDecisions } from './build.ts';
import { type Answer, TEST } from './test.ts';

const open = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8')) as T;
const show = (name: string, { cases, first, firstThree }: Score) =>
  console.log(
    `${name.padEnd(48)} ${cases} appeals  first ${(100 * first).toFixed(1)}%  in the first three ${(100 * firstThree).toFixed(1)}%`,
  );
const keep = (name: string, found: Score): Score => {
  show(name, found);
  return found;
};

const decisions = loadDecisions();
const recorded = open<Record<string, Answer>>(TEST.file);
const test = casesFrom(decisions, { from: TEST.from, fixable: true }).filter((item) => recorded[item.decision.key]);
const archive = archiveUntil(decisions, TEST.until);
const rows = rowsUntil(decisions, TEST.until);
const weights = learnWeights(rows, archive);
const key = ({ decision }: Case) => decision.key;
const agents = byAgents(archive, weights, (item) => ({
  card: recorded[key(item)].read,
  alone: recorded[key(item)].alone,
}));
const fitting = byAgents(archive, weights);

const withMemory = keep(`${TEST.model} with the memory`, score(test, agents));
const alone = keep(
  `${TEST.model} alone`,
  score(test, (item) => recorded[key(item)]?.alone ?? []),
);
const fitted = keep('the count fitted to the patient, no model', score(test, fitting));
const counting = keep('counting', score(test, byCounting(archive)));
const habit = keep('always the most common gap', score(test, byHabit(archive)));

/** An appeal is learned from beside the archive of its own time, so the rows don't depend on where the archive stops. */
const rowsBefore = (year: number) =>
  year < FIRST ? rowsUntil(decisions, year) : rows.filter((row) => row.year <= year);

const curve = [2003, 2005, 2007, 2009, 2011, 2013, 2015, 2017, 2019, 2021, 2023].map((year) => {
  const past = archiveUntil(decisions, year);
  return {
    year,
    decisions: past.all.won + past.all.lost,
    ...keep(`fitted count, archive up to ${year}`, score(test, byAgents(past, learnWeights(rowsBefore(year), past)))),
  };
});

// A larger model that reasons at length, without the memory. It answered 400 of the appeals.
const large = open<Record<string, EvidenceKind[]>>('data/eval/qwen4-max.json');
const both = test.filter((item) => large[key(item)] && recorded[key(item)]);
const larger = {
  model: 'qwen4-max',
  alone: keep(
    'qwen4-max alone',
    score(both, (item) => large[key(item)]),
  ),
  withMemory: keep(`${TEST.model} with the memory, same appeals`, score(both, agents)),
};

// A second reader, from another model family, named what was missing in 200 of the appeals without seeing our labels.
const second = open<Record<string, { kind: string; also: string; fix: string }[]>>('data/eval/second-reader.json');
const read = new Set(Object.keys(second));
const others = casesFrom(decisions, { from: TEST.from }).filter((item) => read.has(key(item)));
const theirs = others
  .map((item) => ({
    ...item,
    truth: second[key(item)]
      .flatMap(({ kind, also }) => [kind, also])
      .filter(isEvidenceKind)
      .filter((kind) => !item.shown.includes(kind)),
  }))
  .filter((item) => item.truth.length > 0);
// Side by side, one kind of evidence at a time: did the second reader name it too, and would a document have answered?
const pairs = decisions
  .filter((item) => read.has(item.key))
  .map((item) =>
    item.missing
      .filter((gap) => gap.reason === 'undocumented')
      .map((gap) => ({ gap, same: second[item.key].find(({ kind, also }) => [kind, also].includes(gap.kind)) })),
  );
const shared = pairs.flat().filter(({ same }) => same);
const judged = shared.filter(({ gap }) => gap.fix);
const reader = {
  decisions: read.size,
  agree: pairs.filter((gaps) => gaps.some(({ same }) => same)).length,
  kinds: pairs.flat().length,
  kindsShared: shared.length,
  judged: judged.length,
  judgedAlike: judged.filter(({ gap, same }) => gap.fix === same?.fix).length,
  ours: keep('fitted count, our labels on the second reader’s part', score(others, fitting)),
  theirs: keep('fitted count, the second reader’s labels', score(theirs, fitting)),
};

const all = Object.values(recorded);
const results = {
  testFrom: TEST.from,
  archiveUntil: TEST.until,
  cases: test.length,
  model: TEST.model,
  withMemory,
  alone,
  fitted,
  counting,
  habit,
  cardFound: all.filter((answer) => answer.found).length,
  asked: all.length,
  larger,
  reader,
  curve,
};
console.log(
  `the right card came back for ${results.cardFound} of ${results.asked} questions; the second reader shares a kind in ${reader.agree} of ${reader.decisions} decisions, names ${reader.kindsShared} of our ${reader.kinds} kinds, and judges ${reader.judgedAlike} of ${reader.judged} alike`,
);
writeFileSync('web/public/data/evaluation.json', `${JSON.stringify(results, null, 2)}\n`);
