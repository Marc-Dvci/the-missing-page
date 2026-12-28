/**
 * Finds the missing page. Counting comes first, so every number can be opened to the decisions behind it. `weigh.ts` fits
 * the count to the patient, and the readings of a language model have a say in the order.
 */
import { type Archive, levels } from './archive.ts';
import { EVIDENCE_KINDS, type EvidenceKind, MEDICINE_KINDS } from './evidence.ts';

/**
 * How many lost appeals a treatment needs before its own count outweighs that of similar treatments.
 * Chosen on appeals from 2021 to 2023, before the test on later ones.
 */
export const PRIOR = 30;

export interface Suggestion {
  kind: EvidenceKind;
  /** Expected share of lost files where a reviewer says this is not documented. */
  share: number;
  /** Lost appeals for this very treatment where a reviewer said so. */
  lostWithout: number;
}

/** Three kinds each, the likeliest first: from the Examiner with the card in hand, and from the same model without it. */
export interface Readings {
  card: readonly EvidenceKind[];
  alone: readonly EvidenceKind[];
}

/** What a first, second and third answer add to a score. Chosen on appeals from 2021 to 2023, before the test. */
const VOICES = { card: [1.75, 1.05, 0.6], alone: [1, 0.6, 0.35] };

/**
 * Three voices, one order: the count fitted to this patient, the Examiner's reading of the card, and what the model says
 * without the memory. The first answer has to be something a reviewer of this very treatment has missed before.
 */
export function settle<T extends Suggestion & { score: number }>(
  weighed: readonly T[],
  { card, alone }: Readings = { card: [], alone: [] },
): T[] {
  const total = ({ kind, score }: T) =>
    score + (VOICES.card[card.indexOf(kind)] ?? 0) + (VOICES.alone[alone.indexOf(kind)] ?? 0);
  const ranked = [...weighed].sort((a, b) => total(b) - total(a) || a.kind.localeCompare(b.kind));
  const first = ranked.slice(0, 3).find((row) => row.lostWithout > 0) ?? ranked[0];
  return first ? [first, ...ranked.filter((row) => row !== first)] : [];
}

/** Ranks every kind of evidence the file lacks by how often its absence was named when similar appeals were lost. */
export function missingPages(
  archive: Archive,
  topicId: string,
  shown: Iterable<EvidenceKind>,
  prior: number = PRIOR,
): Suggestion[] {
  const chain = levels(archive, topicId).reverse();
  const own = archive.counts.get(topicId);
  const have = new Set(shown);
  return EVIDENCE_KINDS.filter((kind) => !have.has(kind) && !MEDICINE_KINDS.includes(kind))
    .map((kind) => {
      // From the whole archive down to this treatment, each level corrects the one above it.
      const share = chain.reduce(
        (above: number, count) => (count.kinds[kind].lostWithout + prior * above) / (count.lost + prior),
        0,
      );
      return { kind, share, lostWithout: own?.kinds[kind].lostWithout ?? 0 };
    })
    .sort((a, b) => b.share - a.share || a.kind.localeCompare(b.kind));
}
