/**
 * "The file does not show it" can mean three things: the record is silent, the step was never taken, or the record
 * says the opposite. A page can only fix the first. This reads every such remark again beside the whole decision.
 *
 *   node --env-file=.env pipeline/steps.ts        reads raw/imr.csv, writes data/steps.json.gz; restarts where it stopped
 *   ... --try 40                                  prints a sample and writes nothing
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { gzipSync } from 'node:zlib';
import { EVIDENCE, type EvidenceKind } from '../src/core/evidence.ts';
import { cleanFindings, quoteIsIn } from '../src/core/text.ts';
import { chatJson, usage } from '../src/llm/client.ts';
import { loadEvidence } from './build.ts';
import { readDecisions } from './read.ts';

const WORK = 'raw/steps.jsonl';
const OUT = 'data/steps.json.gz';
const MODEL = 'deepseek-v4.1-flash-1214';
const SYSTEM = `You read one decision by an independent physician who upheld a health plan's denial, and a numbered list of things the physician found missing from the patient's file. For each one, decide what the decision says about it:

- "silent": the record does not show it, and the decision doesn't settle whether it happened or exists. Phrases such as "no documentation of", "the records do not document", "did not include", "no evidence of", "it is unclear whether", "the provider did not report" are silent.
- "not_done": the decision settles that the step was never taken: the treatment was never tried, the test was not performed, the visit did not happen, the plan does not exist. Read the whole decision: another sentence may settle it, for example a stated reason for NOT adding a medicine.
- "contradicted": the record does speak about it, and says the opposite of what the patient needed: the score is mild, the examination is normal, the patient was not in danger, the test was negative.

When in doubt, answer "silent". For "not_done" and "contradicted", copy from the decision the words that settle it, exactly, 4 to 30 words.
Return JSON: {"items": [{"n": 1, "status": "silent", "words": ""}]}`;

/** What settles a remark: [step never taken, the reviewer's words] or [record says the opposite, the words]. */
export type Settled = Partial<Record<EvidenceKind, ['not_done' | 'contradicted', string]>>;

const { values: args } = parseArgs({
  options: { try: { type: 'string' }, plain: { type: 'boolean', default: false } },
});
const texts = new Map(readDecisions('raw/imr.csv').map((decision) => [decision.key, cleanFindings(decision.findings)]));
const done = new Map<string, Settled>(
  existsSync(WORK) && !args.try
    ? readFileSync(WORK, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as [string, Settled])
    : [],
);
const remarks = loadEvidence()
  .filter((decision) => decision.outcome === 'lost' && !done.has(decision.key))
  .map((decision) => ({ key: decision.key, gaps: decision.missing.filter((gap) => gap.reason === 'undocumented') }))
  .filter(({ gaps }) => gaps.length > 0);
const step = args.try ? remarks.length / Number(args.try) : 1;
const waiting = args.try
  ? [
      ...remarks.filter(({ key }) => ['MN19-30486', 'MN25-45648', 'MN24-41691'].includes(key)),
      ...Array.from({ length: Number(args.try) }, (_, index) => remarks[Math.floor(index * step)]),
    ]
  : remarks;
const total = waiting.length;
let failed = 0;
await Promise.all(
  Array.from({ length: 150 }, async () => {
    for (let item = waiting.pop(); item; item = waiting.pop()) {
      const { key, gaps } = item;
      const text = texts.get(key) ?? '';
      const list = gaps.map((gap, index) => `${index + 1}. ${EVIDENCE[gap.kind].label}: "${gap.quote}"`).join('\n');
      const answer = await chatJson<{ items: { n?: number; status?: string; words?: string }[] }>({
        model: MODEL,
        system: SYSTEM,
        user: `Decision:\n${text}\n\nMissing:\n${list}`,
        maxTokens: 4000,
        thinking: !args.plain,
        accept: (value) => Array.isArray((value as { items?: unknown } | null)?.items),
      }).catch(() => null);
      if (!answer) {
        failed += 1;
        continue;
      }
      // Both need the reviewer's own words. Without them, the record counts as silent.
      const settled: Settled = Object.fromEntries(
        answer.items.flatMap(({ n, status, words }) =>
          (status === 'not_done' || status === 'contradicted') && n && gaps[n - 1] && words && quoteIsIn(words, text)
            ? [[gaps[n - 1].kind, [status, words]]]
            : [],
        ),
      );
      if (args.try) {
        for (const gap of gaps)
          console.log(`${key} ${gap.kind}: ${(settled[gap.kind] ?? ['silent']).join(' <= ')}   | ${gap.quote}`);
        continue;
      }
      done.set(key, settled);
      appendFileSync(WORK, `${JSON.stringify([key, settled])}\n`);
      if (done.size % 1000 === 0) console.log(`${done.size}, ${waiting.length} left of ${total}`, usage);
    }
  }),
);
if (!args.try) {
  const settled = [...done].filter(([, kinds]) => Object.keys(kinds).length > 0).sort();
  writeFileSync(OUT, gzipSync(JSON.stringify(Object.fromEntries(settled)), { level: 9 }));
  console.log(`${done.size} decisions, ${settled.length} with something settled, ${failed} failed`);
}
console.log(usage);
