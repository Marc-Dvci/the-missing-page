/**
 * Teaches the shared memory the most appealed treatments, and measures it. For each one, the Librarian searches, writes
 * the card if the memory doesn't have it, and has Meko replay the same search.
 *
 *   node --env-file=.env pipeline/learn.ts --count 40
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isKnown, type Lesson, learn } from '../src/agents/learn.ts';
import { AgentTools } from '../src/agents/recorder.ts';
import { cardQuestion, type TopicSummary, writeCard } from '../src/core/card.ts';
import type { PackedArchive } from '../src/core/store.ts';
import { Access } from '../src/meko/client.ts';
import { openMeko, packIds } from './meko.ts';

/** Left for the first visitor to teach. */
const NOT_THESE = ['magnetic-resonance-imaging-lumbar-spine', 'onabotulinumtoxina', 'somatropin'];
/** Meko replays at most ten searches a minute. */
const PAUSE = 6500;
const OUT = 'web/public/data/learning.json';

const { values: args } = parseArgs({ options: { count: { type: 'string', default: '40' } } });
const { topics } = JSON.parse(readFileSync('web/public/data/archive.json', 'utf8')) as PackedArchive;
const lessons: Lesson[] = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : [];
const waiting = topics
  .filter((topic) => topic.parent && !NOT_THESE.includes(topic.id))
  .sort((a, b) => b.count[0] + b.count[1] - a.count[0] - a.count[1])
  .slice(0, Number(args.count))
  .filter((topic) => !lessons.some((lesson) => lesson.id === topic.id));

const access = new Access('librarian', ['decisions'], openMeko(), packIds());
const conversation = await access.tool('decisions', 'conversation_create', { title: 'Learning the common treatments' });
for (const { id } of waiting) {
  const started = Date.now();
  const summary = JSON.parse(readFileSync(`web/public/data/topics/${id}.json`, 'utf8')) as TopicSummary;
  const tools = new AgentTools(access, String(conversation.id), []);
  const query = cardQuestion(summary.name);
  const first = await tools.search('decisions', query, 5, 'knowledge_base');
  const known = isKnown(first, summary);
  const learned = known
    ? {
        after: first.quality,
        outcome: 'known',
        scores: [first.hits[0].score ?? 0, first.hits[0].score ?? 0] as [number, number],
      }
    : await learn(tools, query, summary, started);
  const decisions = summary.won + summary.lost;
  lessons.push({
    id,
    name: summary.name,
    decisions,
    before: first.quality,
    known,
    ...learned,
    card: writeCard(summary).length,
  });
  writeFileSync(OUT, `${JSON.stringify(lessons, null, 1)}\n`);
  console.log(
    `${summary.name}: ${first.quality}${known ? ' (known)' : ''} -> ${learned.after} ${learned.scores.map((score) => score.toFixed(2)).join(' -> ')}`,
  );
  await access.wait(Math.max(0, PAUSE - (Date.now() - started)));
}
