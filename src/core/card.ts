/** Writes one topic of the archive as a card for the shared knowledge base, each number followed by a real decision. */
import type { Archive } from './archive.ts';
import { type Decision, EVIDENCE, type EvidenceKind, MEDICINE_KINDS } from './evidence.ts';
import { missingPages } from './gap.ts';
import { topicOf } from './topics.ts';

export interface Example {
  id: string;
  year: number;
  condition: string;
  detail: string;
  quote: string;
  page?: string;
}

export interface KindSummary {
  kind: EvidenceKind;
  /** Lost files where the reviewer said it was not documented, out of all lost files. */
  lostWithout: number;
  wonShown: number;
  lostShown: number;
  /** Lost appeals where the reviewer named this gap, newest first. */
  gaps: Example[];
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
  /** Lost files where at least one page was missing. */
  lostWithGap: number;
  kinds: KindSummary[];
  guidelines: Example[];
}

const EXAMPLES = 12;

/** A quote worth showing: long enough to stand alone, short enough to read. */
const readable = (quote: string): number => (quote.length >= 60 && quote.length <= 260 ? 1 : 0);

function examples(found: Example[]): Example[] {
  return found.sort((a, b) => readable(b.quote) - readable(a.quote) || b.year - a.year).slice(0, EXAMPLES);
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
  const pick = (decision: Decision, item: { detail: string; quote: string; page?: string }): Example => ({
    id: decision.id,
    year: decision.year,
    condition: decision.condition,
    detail: item.detail,
    quote: item.quote,
    ...(item.page ? { page: item.page } : {}),
  });
  const kinds = missingPages(archive, topicId, []).map(({ kind }): KindSummary => {
    const gaps: Example[] = [];
    const wins: Example[] = [];
    for (const decision of decisions) {
      if (decision.outcome === 'lost') {
        const gap = decision.missing.find((item) => item.kind === kind && item.reason === 'undocumented');
        if (gap) gaps.push(pick(decision, gap));
      } else {
        const win = decision.present.find((item) => item.kind === kind);
        if (win) wins.push(pick(decision, win));
      }
    }
    return { kind, ...count.kinds[kind], gaps: examples(gaps), wins: examples(wins) };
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

/** The examples whose condition is described in the patient's words, first. */
export function closest(found: readonly Example[], condition: string): Example[] {
  const words = wordsOf(condition);
  const same = (example: Example) => [...wordsOf(example.condition)].filter((word) => words.has(word)).length;
  return [...found].sort((a, b) => same(b) - same(a));
}

const percent = (part: number, whole: number): string => (whole === 0 ? '0%' : `${Math.round((100 * part) / whole)}%`);

const cite = (example: Example): string => `Decision ${example.id} (${example.year}): "${example.quote}"`;

export function cardName(summary: Pick<TopicSummary, 'id'>): string {
  return `${summary.id}.md`;
}

/** The question every agent asks, so that cards and searches use the same words. */
export function cardQuestion(name: string): string {
  return `${name} denied by the health plan: what was missing from the files that lost the appeal, and what did winning files show?`;
}

export function writeCard(summary: TopicSummary): string {
  const { name, won, lost } = summary;
  const missing = summary.kinds.filter((kind) => kind.lostWithout > 0).slice(0, 4);
  const winning = [...summary.kinds]
    .sort((a, b) => b.wonShown - a.wonShown)
    .filter((kind) => kind.wonShown > 0)
    .slice(0, 4);
  const lines = [
    `# ${cardQuestion(name)}`,
    '',
    `${name} was denied and appealed ${won + lost} times between ${summary.years[0]} and ${summary.years[1]}. Patients won ${won} and lost ${lost}. ` +
      `In ${summary.lostWithGap} of the ${lost} lost appeals, the reviewer named something the file did not show.`,
    '',
    `## ${name} denied: what was missing from the files that lost`,
    '',
  ];
  for (const kind of missing) {
    lines.push(
      `- ${EVIDENCE[kind.kind].label}: missing in ${kind.lostWithout} of ${lost} lost appeals (${percent(kind.lostWithout, lost)}).`,
    );
    if (kind.gaps[0]) lines.push(`  ${cite(kind.gaps[0])}`);
  }
  if (missing.length === 0) lines.push('No reviewer named a missing document for this treatment.');
  lines.push('', `## ${name} approved on appeal: what the winning files showed`, '');
  for (const kind of winning) {
    lines.push(
      `- ${EVIDENCE[kind.kind].label}: cited in ${percent(kind.wonShown, won)} of the ${won} appeals that won and ${percent(kind.lostShown, lost)} of those that lost.`,
    );
    if (kind.wins[0]) lines.push(`  ${cite(kind.wins[0])}`);
  }
  if (summary.guidelines.length > 0) {
    lines.push('', `## ${name}: guidelines the reviewers relied on`, '');
    for (const example of summary.guidelines.slice(0, 3)) lines.push(`- ${cite(example)}`);
  }
  return `${lines.join('\n')}\n`;
}
