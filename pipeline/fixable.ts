/**
 * Would a document have changed the reviewer's mind? For every appeal lost since 2021, each remark that the file does
 * not show something is read again beside the whole decision.
 *
 *   node --env-file=.env pipeline/fixable.ts      reads raw/imr.csv, writes data/fixable.json.gz; restarts where it stopped
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { EVIDENCE, type EvidenceKind, MEDICINE_KINDS } from '../src/core/evidence.ts';
import { cleanFindings } from '../src/core/text.ts';
import { chatJson, usage } from '../src/llm/client.ts';
import { loadDecisions } from './build.ts';
import { readDecisions } from './read.ts';

const FROM = 2021;
const WORK = 'raw/fixable.jsonl';
export const FIXABLE = 'data/fixable.json.gz';
const ANSWERS = ['document', 'step', 'none'] as const;
export type Fix = (typeof ANSWERS)[number];

const SYSTEM = `An independent physician upheld a health plan's denial. You get the decision and a numbered list of things the physician said the file did not show. For each one, decide what could have answered the physician:

- "document": a record that this patient may already have, or a statement the doctor can write from what is already known: a treatment tried and how it failed, a test or score already taken, visit notes, therapy records, a reason, a plan.
- "step": something has to happen first. The decision settles that the treatment was not tried, the test was not done, or the examination did not take place.
- "none": no document would answer it. By the decision's own account the patient does not have the condition, symptom or severity in question, the record says the opposite, or the remark is about medicine in general and not about this file.

First look at how the physician describes this patient. When the physician explains the complaint by something else, finds no sign of the disease, or concludes that the patient doesn't need the urgency or the setting asked for, the answer is "none", also when the words are "no documentation of". When the file is only silent or unclear, and such a patient could well have the thing, the answer is "document".
Return JSON: {"items": [{"n": 1, "because": "at most 15 words", "answer": "document"}]}`;

const { values: args } = parseArgs({ options: { try: { type: 'string' } } });
if (import.meta.main) {
  const texts = new Map(
    readDecisions('raw/imr.csv').map((decision) => [decision.key, cleanFindings(decision.findings)]),
  );
  const done = new Map<string, Partial<Record<EvidenceKind, Fix>>>(
    existsSync(WORK) && !args.try
      ? readFileSync(WORK, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((line) => JSON.parse(line))
      : [],
  );
  const ids = args.try?.split(',');
  const waiting = loadDecisions()
    .filter(
      ({ outcome, year, id, key }) =>
        outcome === 'lost' && year >= FROM && !done.has(key) && (!ids || ids.includes(id)),
    )
    .map((decision) => ({
      key: decision.key,
      gaps: decision.missing.filter((gap) => gap.reason === 'undocumented' && !MEDICINE_KINDS.includes(gap.kind)),
    }))
    .filter(({ gaps }) => gaps.length > 0);
  await Promise.all(
    Array.from({ length: 60 }, async () => {
      for (let item = waiting.pop(); item; item = waiting.pop()) {
        const { key, gaps } = item;
        const list = gaps.map((gap, index) => `${index + 1}. ${EVIDENCE[gap.kind].label}: "${gap.quote}"`).join('\n');
        const answer = await chatJson<{ items: { n?: number; because?: string; answer?: string }[] }>({
          model: 'deepseek-v4.1-flash-1214',
          system: SYSTEM,
          user: `Decision:\n${texts.get(key)}\n\nNot shown:\n${list}`,
          maxTokens: 600,
          accept: (value) => Array.isArray((value as { items?: unknown } | null)?.items),
        });
        const fixes = Object.fromEntries(
          answer.items.flatMap(({ n, answer: fix }) => {
            const known = ANSWERS.find((option) => option === fix);
            return n && gaps[n - 1] && known ? [[gaps[n - 1].kind, known]] : [];
          }),
        );
        if (ids)
          console.log(
            key,
            gaps.map((gap, i) => `${gap.kind} ${fixes[gap.kind]} (${answer.items[i]?.because})`).join(' ; '),
          );
        else appendFileSync(WORK, `${JSON.stringify([key, fixes])}\n`);
        done.set(key, fixes);
      }
    }),
  );
  if (!ids) writeFileSync(FIXABLE, gzipSync(JSON.stringify(Object.fromEntries([...done].sort())), { level: 9 }));
  const total = Object.fromEntries(ANSWERS.map((fix) => [fix, 0]));
  for (const fixes of done.values()) for (const fix of Object.values(fixes)) total[fix] += 1;
  const some = [...done.values()].filter((fixes) => Object.values(fixes).includes('document')).length;
  console.log(`${done.size} decisions, ${some} where a document could have answered`, total, usage);
}
