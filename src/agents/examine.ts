/**
 * The Examiner's reading: which documents this file lacks. It reads the card the shared memory brought back and what
 * the plan's own letter asks for. Plain code then sets the answer beside the count (`decide.ts`).
 */
import { EVIDENCE, EVIDENCE_KINDS, type EvidenceKind, isEvidenceKind, MEDICINE_KINDS } from '../core/evidence.ts';
import { chatJson, type ModelConfig } from '../llm/client.ts';

export const FILE_KINDS = EVIDENCE_KINDS.filter((kind) => !MEDICINE_KINDS.includes(kind));

const EXAMINE = `A health plan refused a treatment. You decide which document the patient should add to the file before appealing to an independent physician.

Kinds of evidence:
${FILE_KINDS.map((kind) => `- ${kind}: ${EVIDENCE[kind].label}`).join('\n')}

Rules:
- When the plan's letter itself names something as missing and the file doesn't show it, that kind comes first.
- When you are given a card from the shared memory, start from how often each kind was missing in the lost appeals for this treatment, then from what fits this patient's condition and file. Without a card, use your own judgement.
- Rank exactly three kinds, the most likely first, none that the file already shows.
- "document": for each kind, the one record to ask for, never two, at most 22 words: which medicine, test, scan or program, and what the record must state. Take the names from the decisions when they fit this patient. Never ask again for what the file shows.
- "term": the one medicine, test, scan or program that names it, as a reviewer would write it, for example "ezetimibe". Only the name, never "trial" or "record". Empty when there is none.
- "why": for each kind, one sentence of at most 25 words, for the patient: what the record would show the reviewer about their case. No numbers, and nothing about how often others were refused.
- "notes" comes first: at most 60 words on what this file lacks, how often that was missing in lost appeals, and what fits this patient.
Return JSON: {"notes": "", "ranked": [{"kind": "", "document": "", "term": "", "why": ""}]}`;

export interface Choice {
  kind: EvidenceKind;
  document: string;
  term: string;
  why: string;
}

export interface Examination {
  request: string;
  condition: string;
  /** What the file shows, each fact with its kind. */
  facts: readonly { kind: EvidenceKind; detail: string }[];
  /** What the plan's letter itself names as missing. */
  asks?: readonly { kind: EvidenceKind; quote: string }[];
  /** The card the shared memory brought back. */
  card?: string;
  model?: string;
  config?: ModelConfig;
}

export async function examine(asked: Examination): Promise<Choice[]> {
  const { request, condition, facts, asks = [], card = '', model, config } = asked;
  const answer = await chatJson<{ ranked: Partial<Record<keyof Choice, unknown>>[] }>(
    {
      model,
      system: EXAMINE,
      user: [
        `Request: ${request}`,
        `Condition: ${condition || 'not stated'}`,
        `The file shows: ${facts.map((fact) => `${fact.kind}: ${fact.detail}`).join('; ') || 'nothing in particular'}`,
        ...asks.map((item) => `The plan’s letter names as missing: ${item.kind}: "${item.quote}"`),
        ...(card === '' ? [] : ['', 'Card from the shared memory:', card]),
      ].join('\n'),
      maxTokens: 900,
      accept: (value) => Array.isArray((value as { ranked?: unknown } | null)?.ranked),
    },
    config,
  );
  const taken = new Set(facts.map((fact) => fact.kind));
  return answer.ranked.flatMap(({ kind, document, term, why }) => {
    if (!isEvidenceKind(kind) || taken.has(kind) || MEDICINE_KINDS.includes(kind)) return [];
    taken.add(kind);
    const [record, name, reason] = [document, term, why].map((value) => String(value ?? '').trim());
    return [{ kind, document: record, term: name, why: reason }];
  });
}
