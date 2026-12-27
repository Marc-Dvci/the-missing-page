/** How a patient's facts are kept in Meko's memory, and read back by the agents that work on the case. */
import { EVIDENCE, EVIDENCE_KINDS, type EvidenceKind } from '../core/evidence.ts';

export interface Fact {
  kind: EvidenceKind;
  detail: string;
  quote: string;
  /** The page it comes from. */
  page: string;
}

const SHOWS = 'The file shows';
const ASKS = 'The plan’s letter asks for';

const stored = (opening: string, { kind, detail, quote, page }: Fact): string =>
  `${opening} ${EVIDENCE[kind].label.toLowerCase()}. ${detail} “${quote}” Page ${page}.`;

export const storedFact = (fact: Fact): string => stored(SHOWS, fact);
export const storedAsk = (ask: Omit<Fact, 'detail'>): string => stored(ASKS, { ...ask, detail: '' });

function read(opening: string, memories: readonly { data?: string }[]): Fact[] {
  return memories.flatMap(({ data = '' }) => {
    const parts = /^(.*?) “(.*)” Page ([a-z0-9-]+)\.$/s.exec(data);
    const kind = EVIDENCE_KINDS.find((item) => data.startsWith(`${opening} ${EVIDENCE[item].label.toLowerCase()}. `));
    if (!parts || !kind) return [];
    const detail = parts[1].slice(`${opening} ${EVIDENCE[kind].label.toLowerCase()}. `.length).trim();
    return [{ kind, detail, quote: parts[2], page: parts[3] }];
  });
}

export const readFacts = (memories: readonly { data?: string }[]): Fact[] => read(SHOWS, memories);
export const readAsks = (memories: readonly { data?: string }[]): Fact[] => read(ASKS, memories);
