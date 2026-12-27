/**
 * Can the shared memory name the page a reviewer said was missing? Tested on appeals lost from 2024 on, with an
 * archive that stops at the end of 2023. Settings were chosen on 2021 to 2023 only.
 *
 *   node pipeline/evaluate.ts            counts only, no key needed
 *   node --env-file=.env pipeline/evaluate.ts --model qwen4-max     also asks a model that has no shared memory
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { archiveUntil, byCounting, byHabit, type Case, casesFrom, type Score, score } from '../src/core/evaluate.ts';
import { EVIDENCE, EVIDENCE_KINDS, type EvidenceKind, isEvidenceKind, MEDICINE_KINDS } from '../src/core/evidence.ts';
import { chatJson, usage } from '../src/llm/client.ts';
import { loadDecisions } from './build.ts';

const TEST_FROM = 2024;
const { values: args } = parseArgs({
  options: {
    model: { type: 'string' },
    sample: { type: 'string', default: '400' },
    concurrency: { type: 'string', default: '40' },
  },
});

const show = (name: string, { cases, first, firstThree }: Score) =>
  console.log(
    `${name.padEnd(42)} ${cases} cases  first ${(100 * first).toFixed(1)}%  in the first three ${(100 * firstThree).toFixed(1)}%`,
  );

const decisions = loadDecisions();
const test = casesFrom(decisions, TEST_FROM);
const archive = archiveUntil(decisions, TEST_FROM - 1);
const results: Record<string, unknown> = { testFrom: TEST_FROM, archiveUntil: TEST_FROM - 1, cases: test.length };

const memory = score(test, byCounting(archive));
const habit = score(test, byHabit(archive));
show('shared memory', memory);
show('always the most common gap', habit);
Object.assign(results, { memory, habit });

const curve = [2003, 2005, 2007, 2009, 2011, 2013, 2015, 2017, 2019, 2021, 2023].map((year) => {
  const past = archiveUntil(decisions, year);
  const point = { year, decisions: past.all.won + past.all.lost, ...score(test, byCounting(past)) };
  show(`archive until ${year} (${point.decisions})`, point);
  return point;
});
results.curve = curve;

// Answers already recorded are scored again without a call.
const model = args.model ?? 'qwen4-max';
{
  const system = `A patient's health plan denied a treatment and the patient lost the appeal, because the file did not document something the reviewer needed. From the request and what the file did show, name the kinds of evidence most likely to have been missing.

Kinds:
${EVIDENCE_KINDS.filter((kind) => !MEDICINE_KINDS.includes(kind))
  .map((kind) => `- ${kind}: ${EVIDENCE[kind].label}`)
  .join('\n')}

Return JSON: {"missing": ["kind", "kind", "kind"]}, the most likely first, exactly three, none that the file already shows.`;
  const cacheFile = `data/eval/${model}.json`;
  mkdirSync('data/eval', { recursive: true });
  const answers: Record<string, EvidenceKind[]> = existsSync(cacheFile)
    ? JSON.parse(readFileSync(cacheFile, 'utf8'))
    : {};
  const key = ({ decision }: Case) => decision.key;
  // Every n-th case, so the sample covers all years and treatments.
  const step = Math.max(1, test.length / Number(args.sample));
  const asked = Array.from(
    { length: Math.min(test.length, Number(args.sample)) },
    (_, index) => test[Math.floor(index * step)],
  );
  const waiting = args.model ? asked.filter((item) => !answers[key(item)]) : [];
  await Promise.all(
    Array.from({ length: Number(args.concurrency) }, async () => {
      for (let item = waiting.pop(); item; item = waiting.pop()) {
        const { decision, shown } = item;
        const reply = await chatJson<{ missing: unknown[] }>({
          model,
          system,
          user: `Request: ${decision.treatment} (${decision.group})\nCondition: ${decision.condition}\nThe file shows: ${decision.present.map((fact) => `${fact.kind}: ${fact.detail}`).join('; ') || 'nothing in particular'}`,
          thinking: true,
          maxTokens: 6000,
          accept: (value) => Array.isArray((value as { missing?: unknown })?.missing),
        }).catch(() => null);
        if (reply) answers[key(item)] = reply.missing.filter(isEvidenceKind).filter((kind) => !shown.includes(kind));
      }
    }),
  );
  writeFileSync(cacheFile, JSON.stringify(answers));
  const answered = asked.filter((item) => answers[key(item)]);
  const alone = score(answered, (item) => answers[key(item)]);
  show(`${model}, no shared memory`, alone);
  const same = score(answered, byCounting(archive));
  show('shared memory on the same cases', same);
  results.modelAlone = { model, ...alone, memoryOnSameCases: same };
  console.log(usage);
}
writeFileSync('web/public/data/evaluation.json', `${JSON.stringify(results, null, 2)}\n`);
