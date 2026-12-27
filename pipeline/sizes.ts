/** How much reading a card saves: its length beside that of the decisions it stands for. Needs the state's CSV in `raw/`. */
import { readFileSync, writeFileSync } from 'node:fs';
import type { Lesson } from '../src/agents/learn.ts';
import { buildArchive, topicOfDecision } from '../src/core/archive.ts';
import { loadDecisions } from './build.ts';
import { readDecisions } from './read.ts';

const length = new Map(readDecisions('raw/imr.csv').map((decision) => [decision.key, decision.findings.length]));
const decisions = loadDecisions();
const archive = buildArchive(decisions);
const total = new Map<string, number>();
for (const decision of decisions) {
  const { id } = topicOfDecision(archive, decision);
  total.set(id, (total.get(id) ?? 0) + (length.get(decision.key) ?? 0));
}
const OUT = 'web/public/data/learning.json';
const lessons = (JSON.parse(readFileSync(OUT, 'utf8')) as Lesson[]).map((lesson) => ({
  ...lesson,
  read: total.get(lesson.id) ?? 0,
}));
writeFileSync(OUT, `${JSON.stringify(lessons, null, 1)}\n`);
const sum = (pick: (lesson: (typeof lessons)[number]) => number) =>
  lessons.reduce((all, lesson) => all + pick(lesson), 0);
console.log(
  `${lessons.length} cards, ${sum((lesson) => lesson.card)} characters, for ${sum((lesson) => lesson.decisions)} decisions of ${sum((lesson) => lesson.read)} characters`,
);
console.log(`Repatha: ${total.get('evolocumab')} characters in its decisions`);
