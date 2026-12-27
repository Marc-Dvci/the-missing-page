/** How the shared memory grows: a search misses the card it needed, the card is written, and the same search is replayed. */
import { cardName, cardTitle, type TopicSummary, writeCard } from '../core/card.ts';
import { MekoError } from '../meko/client.ts';
import type { AgentTools } from './recorder.ts';

export interface Learned {
  /** How Meko graded the replay: "high", "mid" or "low". */
  after: string;
  /** "improved", "unchanged"... in Meko's words. */
  outcome: string;
  /** Best match before and after, from 0 to 1. */
  scores: [number, number];
}

/** What one search of the shared memory brought back, and what it took. */
export interface Recall {
  query: string;
  /** How Meko graded the first search. */
  quality: string;
  /** Whether the first search brought back the card of this very treatment. */
  known: boolean;
  /** Best match of the first search, whichever card it came from. */
  score: number;
  ms: number;
  /** The card itself, as Meko gave it back. Empty when it could not be found or written. */
  card: string;
  learned?: Learned;
}

/** What the learning round recorded about one treatment. */
export interface Lesson {
  id: string;
  name: string;
  decisions: number;
  /** The first patient's question, and what the memory did about it. */
  asked: Omit<Recall, 'card'>;
  /** Length of the card in characters, and of the decisions it stands for. */
  card: number;
  read?: number;
  /** Another patient's question about the same treatment, in other words. */
  later?: { query: string; known: boolean; ms: number };
}

interface Replay {
  indexing?: boolean;
  outcome?: string;
  before?: { best_score: number | null };
  after?: { band: string; best_score: number | null };
}

/** This treatment's own card, when it is among the passages. Cards read alike, so a strong match can be a neighbour's. */
export function fromCard(passages: readonly string[], summary: Pick<TopicSummary, 'name'>): string {
  const title = cardTitle(summary.name);
  return passages.find((text) => text.includes(`${title}\n`)) ?? '';
}

/** Meko writes a search to its log a few seconds after answering it. */
const LOG_TRIES = 12;
const REPLAYS = 3;
/** How far apart two clocks may be, in milliseconds. */
const CLOCKS = 30_000;
/** How many cards a search brings back. */
const CARDS = 5;
const INDEX_TRIES = 10;

/** Asks the shared memory about a treatment. When the right card isn't there and `mayLearn`, writes it and asks again. */
export async function recall(
  tools: AgentTools,
  query: string,
  summary: TopicSummary,
  mayLearn: () => Promise<boolean> = async () => true,
): Promise<Recall> {
  const searchedAt = Date.now();
  const first = await tools.search('decisions', query, CARDS, 'knowledge_base');
  const found: Recall = {
    query,
    quality: first.quality,
    known: false,
    score: first.hits[0]?.score ?? 0,
    ms: Date.now() - searchedAt,
    card: fromCard(
      first.hits.map((hit) => hit.text),
      summary,
    ),
  };
  if (found.card !== '') return { ...found, known: true };
  if (!(await mayLearn())) return found;
  const learned = await learn(tools, query, summary, searchedAt, found.score);
  let card = '';
  for (let round = 0; round < INDEX_TRIES && card === ''; round += 1) {
    if (round > 0) await tools.wait(2500);
    const again = await tools.search('decisions', query, CARDS, 'knowledge_base');
    card = fromCard(
      again.hits.map((hit) => hit.text),
      summary,
    );
  }
  return { ...found, learned, card };
}

/** `searchedAt` is when the weak search was made, so that an older one with the same words is never replayed. */
async function learn(
  tools: AgentTools,
  query: string,
  summary: TopicSummary,
  searchedAt: number,
  before: number,
): Promise<Learned> {
  await tools.file('decisions', cardName(summary), writeCard(summary));
  const id = await logged(tools, query, searchedAt);
  let replay: Replay = {};
  for (let round = 0; round < REPLAYS; round += 1) {
    replay = await tools
      .call('decisions', 'selflearning_verify', { log_id: id }, `replay of: ${query}`)
      .catch((error) => replayByHand(error, tools, query, before));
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

/** Meko keeps fifty replayed searches per datapack. After that, the same search is simply made again. */
async function replayByHand(error: unknown, tools: AgentTools, query: string, before: number): Promise<Replay> {
  if (!(error instanceof MekoError && error.code === 'LIMIT_REACHED')) throw error;
  const { quality, hits } = await tools.search('decisions', query, CARDS, 'knowledge_base');
  const score = hits[0]?.score ?? 0;
  return {
    outcome: score > before ? 'improved' : 'no_change',
    before: { best_score: before },
    after: { band: quality, best_score: score },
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
