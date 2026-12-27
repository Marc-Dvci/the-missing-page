/** The final test: which appeals, which memory, which model, and where its answers are recorded. */
import type { EvidenceKind } from '../src/core/evidence.ts';

export const TEST = {
  from: 2024,
  until: 2023,
  appeals: 300,
  model: 'deepseek-v4.1-flash-1214',
  file: 'data/eval/meko.json',
};

export interface Answer {
  /** Whether the search brought back the card of this very treatment, and how long it took. */
  found: boolean;
  ms: number;
  /** Whether the treatment is too rare for a card of its own and shares one with its family. */
  rare: boolean;
  /** The Examiner's reading of the card, and that reading set beside the count, as in the product. */
  read: EvidenceKind[];
  withMemory: EvidenceKind[];
  alone: EvidenceKind[];
}
