/**
 * Reads each public decision into evidence: what the reviewer found in the file, and what was missing.
 *
 *   node pipeline/extract.ts --in raw/imr.csv --out raw/extracted.jsonl [--from 2016] [--limit 100] [--sample 7]
 *
 * The run can be stopped and restarted: decisions already in the output are skipped. A quote is kept only when the
 * reviewer's text contains it, so every item in the archive can be traced to a sentence somebody wrote.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { type Finding, GAP_REASONS, type Gap, isEvidenceKind } from '../src/core/evidence.ts';
import { cleanFindings, quoteIsIn, saysUndocumented } from '../src/core/text.ts';
import { chatJson, usage } from '../src/llm/client.ts';
import { type RawDecision, readDecisions } from './read.ts';

const { values: args } = parseArgs({
  options: {
    in: { type: 'string', default: 'raw/imr.csv' },
    out: { type: 'string', default: 'raw/extracted.jsonl' },
    from: { type: 'string', default: '2001' },
    limit: { type: 'string' },
    sample: { type: 'string' },
    model: { type: 'string', default: 'qwen4-35b-a3b' },
    concurrency: { type: 'string', default: '40' },
    thinking: { type: 'boolean', default: false },
  },
});

const SYSTEM = `You read decisions written by independent physicians who reviewed a health plan's denial. Report what decided the case, using only the reviewer's words.

Kinds of evidence:
- tried_failed: earlier treatments, drugs or steps that were tried and failed, or that should have been tried first
- cannot_take: a contraindication, allergy or side effect that rules out the usual treatment
- baseline: a measurement from before treatment started (starting weight, first score)
- benefit: improvement or stability since starting the requested treatment
- severity: a current score, count, stage, BMI or other measure of how severe it is
- diagnosis: what confirms the diagnosis itself
- imaging: a scan or X-ray report
- lab: a blood, drug-level, biopsy, sleep-study or genetic result
- conservative: physical therapy, exercise, diet, brace or similar simple care
- lower_level: outpatient or less intensive care tried, failed, enough, or unsafe
- safety: risk of harm to self or others, falls, dangerous complications
- function: effect on daily activities, school or work
- comorbidity: other diagnoses that matter here
- history: personal or family history (for example cancer in the family)
- visit_notes: progress notes, examination findings, chart notes
- specialist: a specialist's evaluation or recommendation
- plan: treatment plan, goals, progress tracking, length of treatment
- dose: reason for the dose, quantity, frequency or number of sessions
- alternatives: why an equivalent or covered alternative is or is not enough
- emergency: symptoms that made urgent care reasonable
- network: whether an in-network provider was available
- guideline: a named guideline or society recommendation
- indication: FDA approval, age limit or labelled use
- studies: published research on this use

Return JSON with exactly these keys:
{"treatment": "exact drug, procedure or service requested, generic name first, brand in brackets, lower case",
 "condition": "main condition, lower case",
 "shown": [{"kind": "", "detail": "", "quote": ""}],
 "undocumented": [{"kind": "", "detail": "", "quote": "", "page": ""}],
 "not_met": [{"kind": "", "detail": "", "quote": ""}],
 "not_proven": [{"kind": "", "detail": "", "quote": ""}]}

shown: facts about THIS patient that the reviewer found in the file and that speak for the request.
undocumented: the reviewer says the file does not show, mention, include or document something, or that it is unclear or not provided. "page" names the document that would have answered it, for example "note showing two topical calcineurin inhibitors were tried and failed".
not_met: the file does show the fact, and the fact speaks against the request.
not_proven: the reviewer says medical research or guidelines do not support this use in general.
Never put a statement against the request in "shown". Use a kind from the list, never invent one. "detail" is at most 14 words. "quote" is 6 to 30 words copied exactly. At most 6 items in "shown" and 4 in each other list, most decisive first. An empty list is a good answer.`;

interface Reply {
  treatment?: unknown;
  condition?: unknown;
  shown?: unknown;
  undocumented?: unknown;
  not_met?: unknown;
  not_proven?: unknown;
}

/** An answer in the wrong shape must fail loudly: read as empty lists it would look like "nothing was missing". */
const isReply = (value: unknown): boolean =>
  typeof value === 'object' &&
  value !== null &&
  ['shown', ...GAP_REASONS].every((key) => Array.isArray((value as Record<string, unknown>)[key]));

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

let kept = 0;
let dropped = 0;

/** Keeps the items whose kind is known and whose quote really is in the decision, one per kind. */
function readItems(value: unknown, findings: string): (Finding & { page?: string })[] {
  const kept: (Finding & { page?: string })[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    const quote = text(item?.quote, 400);
    if (!isEvidenceKind(item?.kind) || !quoteIsIn(quote, findings)) {
      dropped += 1;
      continue;
    }
    if (kept.some((other) => other.kind === item.kind)) continue;
    const page = text(item.page, 160);
    kept.push({ kind: item.kind, detail: text(item.detail, 140), quote, ...(page ? { page } : {}) });
  }
  return kept;
}

async function extract(row: RawDecision): Promise<void> {
  const findings = cleanFindings(row.findings);
  const reply = await chatJson<Reply>({
    model: args.model,
    system: SYSTEM,
    user: `Request category: ${row.treatmentGroup} / ${row.treatmentSub}\nDiagnosis: ${row.diagnosisGroup} / ${row.diagnosisSub}\n\nDecision:\n${findings}`,
    maxTokens: args.thinking ? 5000 : 1100,
    thinking: args.thinking,
    accept: isReply,
  });
  const present = readItems(reply.shown, findings).map(({ kind, detail, quote }) => ({ kind, detail, quote }));
  const missing: Gap[] = GAP_REASONS.flatMap((reason) =>
    readItems(reply[reason], findings).map((item) => ({ ...item, reason })),
  ).map((gap) =>
    // "Undocumented" is what a patient can fix, so it only stands when the reviewer's own words say so.
    gap.reason === 'undocumented' && !saysUndocumented(gap.quote) ? { ...gap, reason: 'not_met' as const } : gap,
  );
  kept += present.length + missing.length;
  appendFileSync(
    args.out,
    `${JSON.stringify({
      key: row.key,
      id: row.id,
      year: row.year,
      outcome: row.outcome,
      group: `${row.treatmentGroup} / ${row.treatmentSub}`,
      treatment: text(reply.treatment, 90).toLowerCase(),
      condition: text(reply.condition, 90).toLowerCase(),
      present,
      missing,
    })}\n`,
  );
}

const done = new Set<string>();
if (existsSync(args.out)) {
  for (const line of readFileSync(args.out, 'utf8').split('\n')) if (line) done.add(JSON.parse(line).key);
}

let rows = readDecisions(args.in).filter((row) => row.year >= Number(args.from) && !done.has(row.key));
rows.sort((a, b) => b.year - a.year);
if (args.sample) {
  const step = Math.max(1, Math.floor(rows.length / Number(args.limit ?? 100)));
  rows = rows.filter((_, index) => index % step === Number(args.sample) % step);
}
if (args.limit) rows = rows.slice(0, Number(args.limit));

console.log(`${done.size} done before, ${rows.length} to read with ${args.model}`);
const started = Date.now();
let next = 0;
let finished = 0;
let failed = 0;
await Promise.all(
  Array.from({ length: Number(args.concurrency) }, async () => {
    while (next < rows.length) {
      const row = rows[next++];
      try {
        await extract(row);
      } catch (error) {
        failed += 1;
        if (failed <= 5) console.log(`failed ${row.id}: ${String(error).slice(0, 200)}`);
      }
      finished += 1;
      if (finished % 500 === 0) {
        const perMinute = Math.round(finished / ((Date.now() - started) / 60000));
        console.log(`${finished}/${rows.length}, ${perMinute} a minute, ${failed} failed, ${JSON.stringify(usage)}`);
      }
    }
  }),
);
console.log(
  `finished ${finished}, failed ${failed}, ${Math.round((Date.now() - started) / 1000)} s, ${JSON.stringify(usage)}`,
);
console.log(`${kept} items kept, ${dropped} dropped because the quote or the kind did not check out`);
