/** Asks YugabyteDB and the browser's counting the same questions about every treatment. One difference fails the run. */
import { buildArchive } from '../src/core/archive.ts';
import type { EvidenceKind } from '../src/core/evidence.ts';
import { missingPages } from '../src/core/gap.ts';
import { Ledger } from '../src/db/ledger.ts';
import { loadDecisions } from './build.ts';
import { openDatabase } from './database.ts';

const FILES: EvidenceKind[][] = [[], ['diagnosis', 'lab', 'visit_notes']];
const archive = buildArchive(loadDecisions());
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
await close();
times.sort((a, b) => a - b);
console.log(
  `${asked} questions on ${treatments.length} treatments, ${different.length} different answers, median ${times[times.length >> 1]} ms, slowest ${times.at(-1)} ms`,
);
if (different.length > 0) throw new Error(`different answers for ${different.join(', ')}`);
