/** Asks YugabyteDB and the browser's counting the same questions about every treatment. One difference fails the run. */
import { readFileSync } from 'node:fs';
import { buildArchive } from '../src/core/archive.ts';
import { groupByTopic, namedIn, summarise } from '../src/core/card.ts';
import type { EvidenceKind } from '../src/core/evidence.ts';
import { missingPages } from '../src/core/gap.ts';
import { adjustments, type Weights } from '../src/core/weigh.ts';
import { Ledger } from '../src/db/ledger.ts';
import { loadDecisions } from './build.ts';
import { openDatabase } from './database.ts';

const FILES: EvidenceKind[][] = [[], ['diagnosis', 'lab', 'visit_notes']];
const NAMES = ['physical therapy', 'trial', 'mg', 'scan'];
const decisions = loadDecisions();
const archive = buildArchive(decisions);
const grouped = groupByTopic(archive, decisions);
const { query, close } = await openDatabase();
const ledger = new Ledger(query);
const treatments = [...archive.map.topics.values()].filter((topic) => topic.parent !== null).map((topic) => topic.id);
const waiting = treatments.flatMap((id) => FILES.map((shown) => ({ id, shown })));
const asked = waiting.length;
const times: number[] = [];
const different: string[] = [];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let item = waiting.pop(); item; item = waiting.pop()) {
      const { ranked, statement } = await ledger.rank(item.id, item.shown);
      times.push(statement.ms);
      const counted = missingPages(archive, item.id, item.shown).filter((row) => row.share > 0);
      const same =
        ranked.length === counted.length &&
        ranked.every(
          (row, index) => row.kind === counted[index].kind && Math.abs(row.share - counted[index].share) < 1e-9,
        );
      if (!same) different.push(item.id);
    }
  }),
);
// How many reviewers named a thing: asked about the gap reviewers wrote down most often for each treatment.
let names = 0;
for (const id of treatments) {
  const summary = summarise(archive, id, grouped.get(id) ?? []);
  const [most] = [...summary.kinds].sort((a, b) => b.lostWithout - a.lostWithout);
  if (!most) continue;
  const counted = await Promise.all(NAMES.map(async (name) => (await ledger.naming(id, most.kind, name)).times));
  names += counted.length;
  if (counted.some((times, index) => times !== namedIn(summary, most.kind, NAMES[index]))) different.push(id);
}
// What the learned weights add, for the words of real requests.
const weights = JSON.parse(readFileSync('web/public/data/weights.json', 'utf8')) as Weights;
let fits = 0;
for (const id of treatments) {
  const [found] = grouped.get(id) ?? [];
  if (!found) continue;
  const { treatment, condition } = found;
  const patient = { topic: id, treatment, condition, shown: FILES[fits % 2] };
  const { added } = await ledger.fit(patient);
  fits += 1;
  if ([...adjustments(weights, patient)].some(([kind, value]) => Math.abs((added.get(kind) ?? 0) - value) > 1e-9))
    different.push(id);
}
await close();
times.sort((a, b) => a - b);
console.log(
  `${asked} rankings, ${names} counts of a name and ${fits} fits to a patient on ${treatments.length} treatments, ${different.length} different answers, median ${times[times.length >> 1]} ms, slowest ${times.at(-1)} ms`,
);
if (different.length > 0) throw new Error(`different answers for ${different.join(', ')}`);
