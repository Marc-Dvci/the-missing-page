/** How the shared memory grows: a search falls short, the missing card is written, and the same search is replayed. */
import { cardName, cardQuestion, type TopicSummary, writeCard } from '../core/card.ts';
import type { AgentTools, SearchAnswer } from './recorder.ts';

export interface Learned {
  /** How Meko graded the replay: "high", "mid" or "low". */
  after: string;
  /** "improved", "unchanged"... in Meko's words. */
  outcome: string;
  /** Best match before and after, from 0 to 1. */
  scores: [number, number];
}

/** What the learning round recorded about one treatment. */
export interface Lesson extends Learned {
  id: string;
  name: string;
  decisions: number;
  /** How Meko graded the first search, and whether it had found this treatment's card. */
  before: string;
  known: boolean;
  /** Length of the card in characters. */
  card: number;
  /** Length of the decisions it stands for. */
  read?: number;
}

interface Replay {
  indexing?: boolean;
  outcome?: string;
  before?: { best_score: number | null };
  after?: { band: string; best_score: number | null };
}

/** A strong match counts only when it is the card of this very treatment, and not one that reads alike. */
export function isKnown(answer: Pick<SearchAnswer, 'quality' | 'hits'>, summary: Pick<TopicSummary, 'name'>): boolean {
  return answer.quality === 'high' && answer.hits.some((hit) => hit.text.includes(cardQuestion(summary.name)));
}

/** Meko writes a search to its log a few seconds after answering it. */
const LOG_TRIES = 12;
const REPLAYS = 3;
/** How far apart two clocks may be, in milliseconds. */
const CLOCKS = 30_000;

/** `searchedAt` is when the weak search was made, so that an older one with the same words is never replayed. */
export async function learn(
  tools: AgentTools,
  query: string,
  summary: TopicSummary,
  searchedAt: number,
): Promise<Learned> {
  await tools.file('decisions', cardName(summary), writeCard(summary));
  const id = await logged(tools, query, searchedAt);
  let replay: Replay = {};
  for (let round = 0; round < REPLAYS; round += 1) {
    replay = await tools.call('decisions', 'selflearning_verify', { log_id: id }, `replay of: ${query}`);
    if (replay.after?.band === 'high' || !replay.indexing) break;
    await tools.wait(2500);
  }
  if (!replay.after) throw new Error(`the replay of "${query}" gave no result`);
  return {
    after: replay.after.band,
    outcome: replay.outcome ?? '',
    scores: [replay.before?.best_score ?? 0, replay.after.best_score ?? 0],
  };
}

async function logged(tools: AgentTools, query: string, searchedAt: number): Promise<string> {
  for (let round = 0; round < LOG_TRIES; round += 1) {
    const { rows = [] } = (await tools.call('decisions', 'selflearning_query_log', { band: 'all', last: '1d' })) as {
      rows?: { id: string; query: string; searched_at: string }[];
    };
    const row = rows.find((item) => item.query === query && Date.parse(item.searched_at) > searchedAt - CLOCKS);
    if (row) return row.id;
    await tools.wait(1500);
  }
  throw new Error(`the search log never showed "${query}"`);
}
