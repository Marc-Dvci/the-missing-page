/** What each agent did, in order, with everything needed to show why. The web page and the audit report read this. */

import type { EvidenceKind } from '../core/evidence.ts';
import type { Suggestion } from '../core/gap.ts';
import type { Leak } from '../core/lesson.ts';
import type { CheckedSentence } from '../core/letter.ts';
import type { Alike, Statement } from '../db/ledger.ts';
import type { PackName } from '../meko/client.ts';
import type { Search } from './clinic.ts';
import type { Decided } from './decide.ts';
import type { Fact } from './facts.ts';
import type { Recall } from './learn.ts';
import type { SharedLesson } from './lessons.ts';

export type AgentName = 'reader' | 'librarian' | 'examiner' | 'clinic' | 'writer' | 'learner';

/** The datapacks each agent may open. Everything else is refused before a call leaves the app. */
export const MAY_OPEN: Record<AgentName, readonly PackName[]> = {
  reader: ['patient'],
  librarian: ['decisions'],
  examiner: ['patient', 'decisions'],
  clinic: ['clinic'],
  writer: ['patient', 'decisions'],
  learner: ['patient', 'decisions'],
};

/** One call to a Meko tool, or one statement on YugabyteDB. */
export interface Call {
  tool: string;
  pack: PackName;
  ms: number;
  /** Search quality as Meko graded it. */
  quality?: string;
  hint?: string;
  results?: { source: string; text: string; score?: number }[];
  note?: string;
  statement?: Statement;
}

/** The decision trace of one step, read back from Meko after the run. */
export interface Recorded {
  plan: string[];
  /** Each phase Meko logged, with its own timing. */
  phases: { name: string; ms: number; detail: string }[];
  /** Documents its search returned, with their scores. */
  found: { document: string; score: number }[];
  /** Statements Meko itself ran on YugabyteDB for this step. */
  queries: number;
  queryMs: number;
}

export interface Step {
  agent: AgentName;
  title: string;
  /** One or two sentences a patient can read. */
  summary: string;
  reasoning: string;
  calls: Call[];
  tokens: { input: number; output: number };
  /** Where this step is recorded in Meko. */
  trace?: { conversation: string; message: string; pack: PackName };
  recorded?: Recorded;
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

export type Precedent = Alike;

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
  /** What the denial letter itself names as missing. */
  asks: Fact[];
  /** The document to ask for, with the appeals behind the choice. */
  gap: Decided & {
    askWhom: string;
    /** Lost appeals for this treatment, and how many of them had the same hole. */
    lost: number;
    lostWithout: number;
    /** Files like this one that lost without the page, and that won with it. */
    lostLikeThis: Precedent[];
    wonLikeThis: Precedent[];
  };
  request_: { to: string; text: string };
  recall: Recall;
  /** Lessons other patients shared about this kind of page. */
  helpedBy: SharedLesson[];
  /** The clinic agent's searches in its own chart. */
  searches: Search[];
  letter: CheckedSentence[];
  refused: CheckedSentence[];
  lesson: {
    drafts: { text: string; leaks: Leak[] }[];
    text: string;
    /** An earlier lesson this case confirms, instead of repeating it. */
    confirms: SharedLesson | null;
    shared: boolean;
    memoryId: string | null;
  };
  refusals: { agent: string; pack: string }[];
  packetHash: string | null;
  steps: Step[];
}
