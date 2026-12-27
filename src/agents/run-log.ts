/** What each agent did, in order, with everything needed to show why. The web page and the audit report read this. */

import type { EvidenceKind } from '../core/evidence.ts';
import type { Suggestion } from '../core/gap.ts';
import type { Leak } from '../core/lesson.ts';
import type { CheckedSentence } from '../core/letter.ts';
import type { PackName } from '../meko/client.ts';

export type AgentName = 'reader' | 'librarian' | 'examiner' | 'clinic' | 'writer' | 'learner';

/** The datapacks each agent may open. Everything else is refused before a call leaves the app. */
export const MAY_OPEN: Record<AgentName, readonly PackName[]> = {
  reader: ['patient', 'next-patient'],
  librarian: ['decisions'],
  examiner: ['patient', 'next-patient', 'decisions'],
  clinic: ['clinic'],
  writer: ['patient', 'next-patient', 'decisions'],
  learner: ['patient', 'next-patient', 'decisions'],
};

export interface MekoCall {
  tool: string;
  pack: PackName;
  ms: number;
  /** Search quality as Meko graded it. */
  quality?: string;
  hint?: string;
  results?: { source: string; text: string; score?: number }[];
  note?: string;
}

export interface Step {
  agent: AgentName;
  title: string;
  /** One or two sentences a patient can read. */
  summary: string;
  reasoning: string;
  calls: MekoCall[];
  tokens: { input: number; output: number };
  /** Where this step is recorded in Meko. */
  trace?: { conversation: string; message: string; pack: PackName };
}

export interface Page {
  id: string;
  title: string;
  from: string;
  stamp: string;
  text: string;
  proves: { kind: EvidenceKind; detail: string; quote: string }[];
  /** True for the page that was missing at first. */
  added?: boolean;
}

export interface Precedent {
  id: string;
  year: number;
  condition: string;
  quote: string;
  page?: string;
}

export interface CaseRun {
  id: string;
  person: string;
  age: number;
  request: string;
  topic: string;
  topicName: string;
  plan: string;
  clinic: string;
  ranAt: string;
  model: string;
  pages: Page[];
  before: Suggestion[];
  after: Suggestion[];
  gap: { kind: EvidenceKind; ask: string; askWhom: string; because: string; precedents: Precedent[] };
  request_: { to: string; text: string };
  search: {
    query: string;
    before: string;
    after: string | null;
    outcome: string | null;
    scores: [number, number] | null;
  };
  /** A lesson another patient shared, when one fits. */
  helpedBy: { lesson: string } | null;
  letter: CheckedSentence[];
  refused: CheckedSentence[];
  lesson: { drafts: { text: string; leaks: Leak[] }[]; text: string; shared: boolean; memoryId: string | null };
  refusals: { agent: string; pack: string }[];
  packetHash: string | null;
  steps: Step[];
}
