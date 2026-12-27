/**
 * Teaches the shared memory the most appealed treatments, and measures it. A patient asks in the words of a real
 * appeal. When the search doesn't bring back the treatment's own card, the Librarian writes it and Meko replays the
 * same search. Later, another patient asks about the same treatment in other words.
 *
 *   node --env-file=.env pipeline/learn.ts --count 36
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fromCard, type Lesson, recall } from '../src/agents/learn.ts';
import { AgentTools } from '../src/agents/recorder.ts';
import { groupByTopic, memoryQuestion, type TopicSummary, writeCard } from '../src/core/card.ts';
import type { Decision } from '../src/core/evidence.ts';
import { type PackedArchive, unpackArchive } from '../src/core/store.ts';
import { Access } from '../src/meko/client.ts';
import { loadDecisions } from './build.ts';
import { onlyPack, openMeko } from './meko.ts';

/** Meko replays at most ten searches a minute. */
const PAUSE = 6500;
const OUT = 'web/public/data/learning.json';

const { values: args } = parseArgs({ options: { count: { type: 'string', default: '36' } } });
const packed = JSON.parse(readFileSync('web/public/data/archive.json', 'utf8')) as PackedArchive;
const lessons: Lesson[] = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : [];
const save = () => writeFileSync(OUT, `${JSON.stringify(lessons, null, 1)}\n`);
const chosen = packed.topics
  .filter((topic) => topic.parent)
  .sort((a, b) => b.count[0] + b.count[1] - a.count[0] - a.count[1])
  .slice(0, Number(args.count));

/** The newest appeal for a treatment, and the newest that names the treatment and the condition in other words. */
const grouped = groupByTopic(unpackArchive(packed), loadDecisions());
function twoPatients(id: string): [Decision, Decision] {
  const newest = [...(grouped.get(id) ?? [])].reverse();
  const [first] = newest;
  const other = newest.find((item) => item.treatment !== first.treatment && item.condition !== first.condition);
  return [first, other ?? newest[1]];
}

const access = new Access('librarian', ['decisions'], openMeko(), onlyPack('decisions', 'decisions'));
const conversation = await access.tool('decisions', 'conversation_create', { title: 'Learning the common treatments' });
const newTools = () => new AgentTools(access, String(conversation.id), []);
const summaryOf = (id: string) => JSON.parse(readFileSync(`web/public/data/topics/${id}.json`, 'utf8')) as TopicSummary;

for (const { id } of chosen.filter((topic) => !lessons.some((lesson) => lesson.id === topic.id))) {
  const started = Date.now();
  const summary = summaryOf(id);
  const [first] = twoPatients(id);
  const { card: _, ...asked } = await recall(newTools(), memoryQuestion(first.treatment, first.condition), summary);
  lessons.push({
    id,
    name: summary.name,
    decisions: summary.won + summary.lost,
    asked,
    card: writeCard(summary).length,
  });
  save();
  console.log(`${summary.name}: ${asked.known ? 'known' : 'learned'} ${asked.quality} ${asked.learned?.after ?? ''}`);
  if (asked.learned) await access.wait(Math.max(0, PAUSE - (Date.now() - started)));
}

for (const lesson of lessons.filter((item) => !item.later)) {
  const [, second] = twoPatients(lesson.id);
  const started = Date.now();
  const query = memoryQuestion(second.treatment, second.condition);
  const { hits } = await newTools().search('decisions', query, 5, 'knowledge_base');
  const passages = hits.map((hit) => hit.text);

  lesson.later = { query, known: fromCard(passages, lesson) !== '', ms: Date.now() - started };
  save();
}
console.log(
  `${lessons.filter((lesson) => lesson.asked.known).length} known at the first question, ${lessons.filter((lesson) => lesson.later?.known).length} of ${lessons.length} when another patient asked in other words`,
);
