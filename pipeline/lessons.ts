/**
 * What lessons change. Sixteen patients, one after the other, each need one page from a clinic archive of 224. The
 * clinic's agent looks for it twice: once with no lessons, once with what the patients before left in Meko.
 *
 *   node --env-file=.env pipeline/lessons.ts      writes data/eval/lessons.json; restarts where it stopped
 *   ... --again                                   starts over, and withdraws the lessons of the last time
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { huntPage, type Search } from '../src/agents/clinic.ts';
import { draftLesson, readLessons, storedConfirmation, storedLesson } from '../src/agents/lessons.ts';
import { AgentTools } from '../src/agents/recorder.ts';
import { usage } from '../src/llm/client.ts';
import { Access } from '../src/meko/client.ts';
import { CHARTS, type ChartPatient, type FiledPage, patients } from './charts.ts';
import { onlyPack, openMeko, packId } from './meko.ts';

const OUT = 'data/eval/lessons.json';
const MODEL = 'deepseek-v4.1-flash-1214';

export interface Hunted {
  id: string;
  searches: Search[];
  /** The page it sent, and whether it was the one that proves the point. */
  file: string;
  right: boolean;
  /** Lessons about this kind of page that it had, and what this patient left. */
  lessons: number;
  left?: 'lesson' | 'confirmation';
}

const charts: Record<string, FiledPage[]> = JSON.parse(readFileSync(CHARTS, 'utf8'));
const results: { alone: Hunted[]; together: Hunted[] } =
  existsSync(OUT) && !process.argv.includes('--again')
    ? JSON.parse(readFileSync(OUT, 'utf8'))
    : { alone: [], together: [] };
const save = () => writeFileSync(OUT, `${JSON.stringify(results, null, 1)}\n`);

const meko = openMeko();
const access = new Access('clinic', ['clinic'], meko, onlyPack('clinic', 'charts'));
const conversation = await access.tool('clinic', 'conversation_create', { title: 'Sixteen patients, one page each' });
const tools = new AgentTools(access, String(conversation.id), []);

if (results.together.length === 0)
  for (const { id } of await tools.memories('clinic', true))
    await meko.rest('DELETE', `/promoted-memories/${id}?datapack_id=${packId('charts')}`);

async function hunt(patient: ChartPatient, lessons: string[]): Promise<Hunted> {
  const pages = charts[patient.id];
  const found = await huntPage({
    request: `Please send one document from the chart of ${patient.person}: ${patient.document}. It is needed for the appeal of ${patient.request}.`,
    lessons,
    // The archive holds every patient of the clinic, so the name goes into each search.
    search: async (words) =>
      (await tools.search('clinic', `${patient.person}: ${words}`, 5, 'knowledge_base')).hits.map((hit) => hit.text),
    files: new Set(pages.map((page) => page.id)),
    model: MODEL,
  });
  const right = found.file === pages[0].id;
  return { id: patient.id, searches: found.searches, file: found.file, right, lessons: lessons.length };
}

const alone = patients.filter(({ id }) => !results.alone.some((done) => done.id === id));
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let patient = alone.shift(); patient; patient = alone.shift()) {
      results.alone.push(await hunt(patient, []));
      save();
    }
  }),
);
for (const patient of patients.filter(({ id }) => !results.together.some((done) => done.id === id))) {
  const known = readLessons(await tools.memories('clinic', true)).filter((lesson) => lesson.kind === patient.kind);
  const hunted = await hunt(
    patient,
    known.map((lesson) => lesson.text),
  );
  if (hunted.right) {
    const page = charts[patient.id][0];
    const { text, same } = await draftLesson({
      kind: patient.kind,
      page: { title: patient.proof.title, text: page.text },
      known,
      names: [patient.person],
      model: MODEL,
    });
    if (same || text) {
      const memory = await tools.remember(
        'clinic',
        same ? storedConfirmation(same.id) : storedLesson(patient.kind, text),
      );
      await tools.call('clinic', 'memory_promote', { memory_ids: [memory] });
      hunted.left = same ? 'confirmation' : 'lesson';
    }
  }
  results.together.push(hunted);
  save();
}
const order = new Map(patients.map(({ id }, index) => [id, index]));
results.alone.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
save();
for (const [name, rows] of Object.entries(results)) {
  const total = rows.reduce((sum, row) => sum + row.searches.length, 0);
  console.log(
    `${name}: ${rows.filter((row) => row.right).length} of ${rows.length} right, ${total} searches; at the first search ${rows.filter((row) => row.right && row.searches.length === 1).length}`,
  );
  console.log(
    rows
      .map((row) => `${row.id} ${row.right ? '' : 'WRONG '}${row.searches.length}${row.left ? ` ${row.left}` : ''}`)
      .join(', '),
  );
}
console.log(usage, meko.budget.used);
