/**
 * Asks the shared memory about every treatment it was taught, again, and counts what it finds at the first search.
 *
 *   node --env-file=.env pipeline/recall.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { isKnown, type Lesson } from '../src/agents/learn.ts';
import { AgentTools } from '../src/agents/recorder.ts';
import type { Call } from '../src/agents/run-log.ts';
import { cardQuestion } from '../src/core/card.ts';
import { Access } from '../src/meko/client.ts';
import { openMeko, packIds } from './meko.ts';

const lessons: Lesson[] = JSON.parse(readFileSync('web/public/data/learning.json', 'utf8'));
const access = new Access('librarian', ['decisions'], openMeko(), packIds());
const conversation = await access.tool('decisions', 'conversation_create', {
  title: 'The same questions, asked again',
});
const calls: Call[] = [];
const tools = new AgentTools(access, String(conversation.id), calls);
const answers: { id: string; quality: string; known: boolean; score: number; ms: number }[] = [];
for (const { id, name } of lessons) {
  const answer = await tools.search('decisions', cardQuestion(name), 5, 'knowledge_base');
  const { ms } = calls[calls.length - 1];
  answers.push({
    id,
    quality: answer.quality,
    known: isKnown(answer, { name }),
    score: answer.hits[0]?.score ?? 0,
    ms,
  });
}
writeFileSync('data/eval/recall.json', `${JSON.stringify(answers, null, 1)}\n`);
const times = answers.map((answer) => answer.ms).sort((a, b) => a - b);
console.log(
  `${answers.filter((answer) => answer.known).length} of ${answers.length} found at the first search, median ${times[times.length >> 1]} ms`,
);
