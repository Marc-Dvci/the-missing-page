/**
 * What one shared lesson changes: the clinic agent's first search for Daniel's page, ten times with Ruth's lesson and
 * ten times without. Writes data/eval/lesson.json.
 *
 *   node --env-file=.env pipeline/lesson.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { PLAN_SEARCH } from '../src/agents/prompts.ts';
import { AgentTools } from '../src/agents/recorder.ts';
import type { CaseRun } from '../src/agents/run-log.ts';
import { chatJson } from '../src/llm/client.ts';
import { Access } from '../src/meko/client.ts';
import { openMeko, packIds } from './meko.ts';

const TIMES = 10;
const { request_, helpedBy } = JSON.parse(readFileSync('web/public/data/runs/daniel.json', 'utf8')) as CaseRun;
if (!helpedBy) throw new Error('Daniel’s run had no lesson to compare with');
const [without] = request_.text.split(' From an earlier case: ');
const access = new Access('clinic', ['clinic'], openMeko(), packIds());
const conversation = await access.tool('clinic', 'conversation_create', { title: 'Repeats of the first search' });
const tools = new AgentTools(access, String(conversation.id), []);

const plan = async (request: string): Promise<string> => {
  const { searches } = await chatJson<{ searches: string[] }>({
    model: 'qwen4-max',
    system: PLAN_SEARCH,
    user: request,
    thinking: true,
    maxTokens: 3000,
    accept: (value) => Array.isArray((value as { searches?: unknown } | null)?.searches),
  });
  return searches[0];
};

const result: Record<string, { search: string; score: number; onTop: boolean }[]> = {};
for (const [name, request] of Object.entries({ without, with: request_.text })) {
  const searches = await Promise.all(Array.from({ length: TIMES }, () => plan(request)));
  result[name] = [];
  // One search at a time, so that they don't compete.
  for (const search of searches) {
    const { hits } = await tools.search('clinic', `Daniel Cho: ${search}`, 4, 'knowledge_base');
    const isPage = (text = '') => text.includes('CORNER DRUG');
    const score = hits.find((hit) => isPage(hit.text))?.score ?? 0;
    result[name].push({ search, score, onTop: isPage(hits[0]?.text) });
  }
}
writeFileSync('data/eval/lesson.json', `${JSON.stringify(result, null, 1)}\n`);
for (const [name, rows] of Object.entries(result)) {
  const scores = rows.map((row) => row.score).sort((a, b) => a - b);
  const median = (scores[TIMES / 2 - 1] + scores[TIMES / 2]) / 2;
  const pharmacy = rows.filter((row) => /pharmacy|fill history/i.test(row.search)).length;
  console.log(
    `${name} the lesson: ${pharmacy} of ${TIMES} ask for the pharmacy record, median match ${median.toFixed(2)}, on top ${rows.filter((row) => row.onTop).length} times`,
  );
}
