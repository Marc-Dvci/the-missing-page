/**
 * The final test, on Meko. A datapack holds the memory as it stood at the end of 2023. For every appeal lost since
 * then, an agent searches it in the reviewer's own words for the treatment and the condition, and decides from what
 * comes back. The same model also answers without any memory.
 *
 *   node --env-file=.env pipeline/past.ts --cards      writes the cards and files them in the datapack
 *   node --env-file=.env pipeline/past.ts              asks; restarts where it stopped, writes data/eval/meko.json
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { type Choice, examine } from '../src/agents/examine.ts';
import { fromCard } from '../src/agents/learn.ts';
import { AgentTools } from '../src/agents/recorder.ts';
import { cardName, groupByTopic, memoryQuestion, summarise, writeCard } from '../src/core/card.ts';
import { archiveUntil, type Case, casesFrom } from '../src/core/evaluate.ts';
import { combine, missingPages } from '../src/core/gap.ts';
import { topicOf } from '../src/core/topics.ts';
import { usage } from '../src/llm/client.ts';
import { Access } from '../src/meko/client.ts';
import { loadDecisions } from './build.ts';
import { fileAll } from './filing.ts';
import { onlyPack, openMeko, packId } from './meko.ts';
import { type Answer, TEST } from './test.ts';

const { values: args } = parseArgs({ options: { cards: { type: 'boolean', default: false } } });
const decisions = loadDecisions();
const archive = archiveUntil(decisions, TEST.until);
const cases = casesFrom(decisions, { from: TEST.from, fixable: true });
/** Evenly spread over the years and treatments, to stay inside the plan's searches. */
const sample = Array.from(
  { length: TEST.appeals },
  (_, index) => cases[Math.floor((index * cases.length) / TEST.appeals)],
);
const topicIn = ({ decision }: Case) => topicOf(archive.map, decision);
const meko = openMeko();
const access = new Access('librarian', ['decisions'], meko, onlyPack('decisions', 'past'));

const inTurns = async <T>(items: T[], at: number, work: (item: T) => Promise<void>): Promise<void> => {
  const waiting = [...items];
  await Promise.all(
    Array.from({ length: at }, async () => {
      for (let item = waiting.shift(); item !== undefined; item = waiting.shift()) await work(item);
    }),
  );
};

if (args.cards) {
  const grouped = groupByTopic(
    archive,
    decisions.filter((decision) => decision.year <= TEST.until),
  );
  const treatments = [...archive.map.topics.values()].filter((topic) => topic.parent !== null).map((topic) => topic.id);
  const wanted = [...new Set([...treatments, ...cases.map(topicIn)])].filter((id) => grouped.has(id));
  await fileAll(
    meko,
    packId('past'),
    wanted.map((id) => {
      const summary = summarise(archive, id, grouped.get(id) ?? []);
      return { name: cardName(summary), content: writeCard(summary) };
    }),
  );
  console.log(`${wanted.length} cards filed for ${cases.length} appeals`);
} else {
  const answers: Record<string, Answer> = existsSync(TEST.file) ? JSON.parse(readFileSync(TEST.file, 'utf8')) : {};
  const conversation = await access.tool('decisions', 'conversation_create', { title: 'The test on later appeals' });
  await inTurns(
    sample.filter((test) => !answers[test.decision.key]),
    8,
    async (test) => {
      const { decision } = test;
      const about = archive.map.topics.get(topicIn(test));
      const name = about?.name ?? '';
      const family = about?.parent === null ? name : '';
      const tools = new AgentTools(access, String(conversation.id), []);
      const started = Date.now();
      const found = await tools.lookUp('decisions', memoryQuestion(decision.treatment, decision.condition, family), 5);
      const ms = Date.now() - started;
      const card = fromCard(found, { name });
      const asked = {
        request: decision.treatment,
        condition: decision.condition,
        facts: decision.present,
        model: TEST.model,
      };
      const counts = missingPages(archive, topicIn(test), test.shown);
      const [read, alone] = await Promise.all([examine({ ...asked, card: card || found[0] }), examine(asked)]);
      const kinds = (choices: Choice[]) => choices.map((choice) => choice.kind);
      answers[decision.key] = {
        found: card !== '',
        rare: family !== '',
        ms,
        read: kinds(read),
        withMemory: combine(counts, kinds(read)).slice(0, 3),
        alone: kinds(alone),
      };
      writeFileSync(TEST.file, `${JSON.stringify(answers, null, 1)}\n`);
    },
  );
  const all = Object.values(answers);
  console.log(`${all.length} appeals, the right card found for ${all.filter((answer) => answer.found).length}`, usage);
}
