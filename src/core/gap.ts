/**
 * Finds the missing page. Plain counting decides, so the same file always gets the same answer and every number can
 * be opened to the decisions behind it. A language model never chooses the page.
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
}

/**
 * Sets a reader's three answers beside the count. Weights chosen on appeals from 2021 to 2023, where the two together
 * did better than either: a reader's first answer stands unless reviewers missed another kind much more often.
 */
const WEIGHTS = [2.5, 1.5, 0.875];

export function combine(counts: readonly Suggestion[], read: readonly EvidenceKind[]): EvidenceKind[] {
  const place = new Map(read.map((kind, index) => [kind, WEIGHTS[index] ?? 0]));
  return counts
    .map(({ kind, share }) => ({ kind, weight: Math.log(share + 1e-4) + (place.get(kind) ?? 0) }))
    .sort((a, b) => b.weight - a.weight || a.kind.localeCompare(b.kind))
    .map(({ kind }) => kind);
}

/** Ranks every kind of evidence the file lacks by how often its absence was named when similar appeals were lost. */
export function missingPages(
  archive: Archive,
  topicId: string,
  shown: Iterable<EvidenceKind>,
  prior: number = PRIOR,
): Suggestion[] {
  const chain = levels(archive, topicId).reverse();
  const have = new Set(shown);
  return EVIDENCE_KINDS.filter((kind) => !have.has(kind) && !MEDICINE_KINDS.includes(kind))
    .map((kind) => {
      // From the whole archive down to this treatment, each level corrects the one above it.
      const share = chain.reduce(
        (above: number, count) => (count.kinds[kind].lostWithout + prior * above) / (count.lost + prior),
        0,
      );
      return { kind, share };
    })
    .sort((a, b) => b.share - a.share || a.kind.localeCompare(b.kind));
}
