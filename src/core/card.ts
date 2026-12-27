/** Writes one topic of the archive as a card for the shared knowledge base, each number followed by a real decision. */
import type { Archive } from './archive.ts';
import { type Decision, EVIDENCE, type EvidenceKind, type Fix, type Gap, MEDICINE_KINDS } from './evidence.ts';
import { missingPages } from './gap.ts';
import { topicOf } from './topics.ts';

export interface Example {
  id: string;
  year: number;
  condition: string;
  detail: string;
  quote: string;
  page?: string;
  fix?: Fix;
}

export interface KindSummary {
  kind: EvidenceKind;
  /** Lost files where the reviewer said it was not documented, out of all lost files. */
  lostWithout: number;
  /** Of those, the ones where the step had never been taken. */
  never: number;
  wonShown: number;
  lostShown: number;
  /** Lost appeals where the reviewer named this gap, newest first. */
  gaps: Example[];
  /** The reviewer's words in every one of those appeals, to count who named a medicine or a test. */
  said: string[];
  /** Won appeals where the reviewer relied on it, newest first. */
  wins: Example[];
}

export interface TopicSummary {
  id: string;
  name: string;
  names: string[];
  group: string;
  parent: string | null;
  won: number;
  lost: number;
  years: [number, number];
  /** Lost files where the reviewer found too little evidence for the treatment itself. */
  unproven: number;
  /** Lost files where at least one page was missing. */
  lostWithGap: number;
  kinds: KindSummary[];
  guidelines: Example[];
}

const EXAMPLES = 12;

/** A quote worth showing: long enough to stand alone, short enough to read. */
const readable = (quote: string): number => (quote.length >= 60 && quote.length <= 260 ? 1 : 0);

/** Remarks a document could have answered come first, and those no page would change come last. */
const RANK: Record<Fix | 'unread', number> = { document: 0, unread: 1, step: 2, none: 3 };
const fixable = (example: Example): number => RANK[example.fix ?? 'unread'];

function examples(found: Example[]): Example[] {
  return found
    .sort((a, b) => fixable(a) - fixable(b) || readable(b.quote) - readable(a.quote) || b.year - a.year)
    .slice(0, EXAMPLES);
}

/** The decisions of each topic, and of the group above it. */
export function groupByTopic(archive: Archive, decisions: readonly Decision[]): Map<string, Decision[]> {
  const byTopic = new Map<string, Decision[]>();
  for (const decision of decisions) {
    const id = topicOf(archive.map, decision);
    for (const target of [id, archive.map.topics.get(id)?.parent]) {
      if (!target) continue;
      const list = byTopic.get(target);
      if (list) list.push(decision);
      else byTopic.set(target, [decision]);
    }
  }
  return byTopic;
}

export function summarise(archive: Archive, topicId: string, decisions: readonly Decision[]): TopicSummary {
  const topic = archive.map.topics.get(topicId);
  const count = archive.counts.get(topicId);
  if (!topic || !count) throw new Error(`no topic ${topicId}`);
  const years = decisions.map((decision) => decision.year);
  const pick = (decision: Decision, item: Pick<Gap, 'detail' | 'quote' | 'page' | 'fix'>): Example => ({
    id: decision.id,
    year: decision.year,
    condition: decision.condition,
    detail: item.detail,
    quote: item.quote,
    ...(item.page ? { page: item.page } : {}),
    ...(item.fix ? { fix: item.fix } : {}),
  });
  const kinds = missingPages(archive, topicId, []).map(({ kind }): KindSummary => {
    const gaps: Example[] = [];
    const wins: Example[] = [];
    const said: string[] = [];
    for (const decision of decisions) {
      if (decision.outcome === 'lost') {
        const named = decision.missing.filter((item) => item.kind === kind && item.reason === 'undocumented');
        if (named.length > 0) {
          gaps.push(pick(decision, named[0]));
          said.push(named.map((item) => item.quote).join(' '));
        }
      } else {
        const win = decision.present.find((item) => item.kind === kind);
        if (win) wins.push(pick(decision, win));
      }
    }
    return { kind, ...count.kinds[kind], gaps: examples(gaps), wins: examples(wins), said };
  });
  const guidelines = decisions
    .filter((decision) => decision.outcome === 'won')
    .flatMap((decision) =>
      decision.present.filter((item) => item.kind === 'guideline').map((item) => pick(decision, item)),
    );
  return {
    id: topicId,
    name: topic.name,
    names: topic.names.slice(0, 12),
    group: topic.group,
    parent: topic.parent,
    won: count.won,
    lost: count.lost,
    unproven: count.unproven,
    years: [Math.min(...years), Math.max(...years)],
    lostWithGap: decisions.filter(
      (decision) =>
        decision.outcome === 'lost' &&
        decision.missing.some((gap) => gap.reason === 'undocumented' && !MEDICINE_KINDS.includes(gap.kind)),
    ).length,
    kinds: kinds.filter((kind) => kind.lostWithout + kind.wonShown + kind.lostShown > 0),
    guidelines: examples(guidelines),
  };
}

const wordsOf = (condition: string): Set<string> => new Set(condition.toLowerCase().match(/[a-z]{5,}/g) ?? []);

/** Counts the lost appeals whose reviewer named this very thing, such as "ezetimibe". */
export function namedIn(summary: TopicSummary, kind: EvidenceKind, term: string): number {
  const said = summary.kinds.find((item) => item.kind === kind)?.said ?? [];
  return said.filter((words) => words.toLowerCase().includes(term.toLowerCase())).length;
}

/** The examples that name the thing first, then those whose condition is described in the patient's words. */
export function closest(found: readonly Example[], condition: string, term = ''): Example[] {
  const words = wordsOf(condition);
  const names = (example: Example) => Number(term !== '' && example.quote.toLowerCase().includes(term.toLowerCase()));
  const same = (example: Example) => [...wordsOf(example.condition)].filter((word) => words.has(word)).length;
  return [...found].sort((a, b) => names(b) - names(a) || fixable(a) - fixable(b) || same(b) - same(a));
}

const percent = (part: number, whole: number): string => (whole === 0 ? '0%' : `${Math.round((100 * part) / whole)}%`);

const cite = (example: Example): string => `Decision ${example.id} (${example.year}): "${example.quote}"`;

export function cardName(summary: Pick<TopicSummary, 'id'>): string {
  return `${summary.id}.md`;
}

/** An agent tells by this title whose card it is. */
export function cardTitle(name: string): string {
  return `Appeals for ${name}`;
}

/** What an agent asks the shared memory, in the words of the patient's own letter. A rare treatment shares the card of its family. */
export function memoryQuestion(treatment: string, condition = '', family = ''): string {
  const about = condition.trim() === '' ? '' : ` for ${condition.trim()}`;
  const kind = family === '' ? '' : ` (${family})`;
  return `A health plan refused ${treatment.trim()}${kind}${about}. What did the files that lost their appeal not show?`;
}

const KINDS_ON_CARD = 5;
const NAMED_ON_CARD = 7;

/**
 * One title and plain lines under it. Meko cuts a document at every heading, and an agent that reads half a card
 * decides from half the evidence, so the card has a single heading and comes back whole.
 */
export function writeCard(summary: TopicSummary): string {
  const { name, won, lost, years } = summary;
  const missing = summary.kinds.filter((kind) => kind.lostWithout > 0).slice(0, KINDS_ON_CARD);
  const winning = [...summary.kinds]
    .sort((a, b) => b.wonShown - a.wonShown)
    .filter((kind) => kind.wonShown > 0)
    .slice(0, 4);
  const other = summary.names.filter((spelling) => !name.toLowerCase().includes(spelling)).slice(0, 5);
  const lines = [
    `${name}${other.length > 0 ? ` (also written ${other.join(', ')})` : ''} was refused and appealed ${won + lost} times between ${years[0]} and ${years[1]}. ` +
      `Patients won ${won} and lost ${lost}. In ${summary.lostWithGap} of the lost appeals, the reviewer named something the file did not show.`,
    missing.length > 0
      ? 'What the lost files did not show:'
      : 'No reviewer named a missing document for this treatment.',
  ];
  for (const kind of missing) {
    lines.push(
      `- ${EVIDENCE[kind.kind].label} [${kind.kind}]: missing in ${kind.lostWithout} of ${lost} lost appeals (${percent(kind.lostWithout, lost)}).` +
        (kind.never > 0 ? ` In ${kind.never} of those, the step had never been taken.` : ''),
    );
    if (kind.gaps[0]) lines.push(`  ${cite(kind.gaps[0])}`);
    const named = kind.gaps.slice(1, NAMED_ON_CARD).map((gap) => `${gap.detail.replace(/\.$/, '')} (${gap.id})`);
    if (named.length > 0) lines.push(`  Other reviewers: ${named.join('; ')}.`);
  }
  if (winning.length > 0) lines.push('What the winning files showed:');
  for (const kind of winning) {
    lines.push(
      `- ${EVIDENCE[kind.kind].label} [${kind.kind}]: cited in ${percent(kind.wonShown, won)} of the ${won} appeals that won and ${percent(kind.lostShown, lost)} of those that lost.`,
    );
    if (kind.wins[0]) lines.push(`  ${cite(kind.wins[0])}`);
  }
  if (summary.unproven > 0)
    lines.push(
      `In ${summary.unproven} of the ${lost} lost appeals, the reviewer found too little medical evidence for the treatment itself. No page of the file changes that; a published study may.`,
    );
  if (summary.guidelines.length > 0)
    lines.push(
      'Guidelines the reviewers relied on:',
      ...summary.guidelines.slice(0, 2).map((example) => `- ${cite(example)}`),
    );
  return `# ${cardTitle(name)}\n\n${lines.join('\n')}\n`;
}
