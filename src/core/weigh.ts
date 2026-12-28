/**
 * Fits the count to the patient. The archive says how often each document was missing for a treatment; the words of the
 * request and what the file already shows say which of them this patient is likely to lack. Every weight was learned from
 * lost appeals (`train.ts`), and a score is a plain sum, so it can be read back word by word.
 */
import type { EvidenceKind } from './evidence.ts';
import type { Suggestion } from './gap.ts';

/** Weights in hundredths, one for each kind in `kinds`. A weight of 69 doubles the share it applies to. */
export interface Weights {
  kinds: EvidenceKind[];
  /** For the treatment itself, or its family. */
  topics: Record<string, number[]>;
  /** For each kind of evidence the file shows. */
  shows: Record<string, number[]>;
  /** For each word of the treatment and the condition. */
  words: Record<string, number[]>;
}

export interface Patient {
  topic: string;
  treatment: string;
  condition: string;
  shown: Iterable<EvidenceKind>;
}

/** Keeps a kind that no reviewer has named yet above zero. */
export const FLOOR = 0.001;

/** The words of a request: three letters or more, each once. */
export const wordsIn = (treatment: string, condition: string): string[] => [
  ...new Set(`${treatment} ${condition}`.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []),
];

/** Every weight under the name it has in the database. */
export const features = ({ topics, shows, words }: Weights): [feature: string, row: number[]][] => [
  ...Object.entries(topics).map(([id, row]): [string, number[]] => [`treatment ${id}`, row]),
  ...Object.entries(shows).map(([kind, row]): [string, number[]] => [`shows ${kind}`, row]),
  ...Object.entries(words).map(([word, row]): [string, number[]] => [`word ${word}`, row]),
];

/** What the weights add for each kind. The words share one voice, so a long request does not shout. */
export function adjustments(weights: Weights, { topic, treatment, condition, shown }: Patient): Map<string, number> {
  const known = wordsIn(treatment, condition).filter((word) => Object.hasOwn(weights.words, word));
  const none = weights.kinds.map(() => 0);
  const voices = known.map((word) => weights.words[word]);
  const file = [...new Set(shown)].map((kind) => weights.shows[kind] ?? none);
  const own = weights.topics[topic] ?? none;
  return new Map(
    weights.kinds.map((kind, index) => {
      const said = voices.reduce((sum, row) => sum + row[index], 0) / Math.sqrt(Math.max(1, known.length));
      const seen = file.reduce((sum, row) => sum + row[index], 0);
      return [kind, (own[index] + seen + said) / 100];
    }),
  );
}

/** The kinds the file lacks, the likeliest first: the count, times what the weights make of this patient. */
export function weigh<T extends Suggestion>(
  counts: readonly T[],
  added: ReadonlyMap<string, number>,
): (T & { score: number })[] {
  return counts
    .map((row) => ({ ...row, score: Math.log(row.share + FLOOR) + (added.get(row.kind) ?? 0) }))
    .sort((a, b) => b.score - a.score || a.kind.localeCompare(b.kind));
}
