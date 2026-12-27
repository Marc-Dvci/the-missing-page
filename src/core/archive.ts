/** Counts, for each topic, which evidence was in the files that won and which was missing from the files that lost. */
import { type Decision, EVIDENCE_KINDS, type EvidenceKind } from './evidence.ts';
import { buildTopics, type Topic, type TopicMap, topicOf } from './topics.ts';

export interface KindCount {
  /** Files that won and showed it. */
  wonShown: number;
  /** Files that lost although they showed it. */
  lostShown: number;
  /** Files that lost, where the reviewer said it was not documented. */
  lostWithout: number;
  /** Of those, the ones where the step had never been taken, so no page could have shown it. */
  never: number;
}

export interface TopicCount {
  won: number;
  lost: number;
  /** Lost appeals where the reviewer found too little evidence for the treatment itself. No page of the file fixes that. */
  unproven: number;
  kinds: Record<EvidenceKind, KindCount>;
}

export interface Archive {
  map: TopicMap;
  counts: Map<string, TopicCount>;
  all: TopicCount;
}

export function emptyCount(): TopicCount {
  return {
    won: 0,
    lost: 0,
    unproven: 0,
    kinds: Object.fromEntries(
      EVIDENCE_KINDS.map((kind) => [kind, { wonShown: 0, lostShown: 0, lostWithout: 0, never: 0 }]),
    ) as Record<EvidenceKind, KindCount>,
  };
}

function add(count: TopicCount, decision: Decision): void {
  count[decision.outcome] += 1;
  for (const { kind } of decision.present) {
    count.kinds[kind][decision.outcome === 'won' ? 'wonShown' : 'lostShown'] += 1;
  }
  if (decision.outcome !== 'lost') return;
  for (const kind of new Set(undocumented(decision))) {
    count.kinds[kind].lostWithout += 1;
    const gaps = decision.missing.filter((gap) => gap.kind === kind && gap.reason === 'undocumented');
    if (gaps.every((gap) => gap.fix === 'step')) count.kinds[kind].never += 1;
  }
  if (decision.missing.some((gap) => gap.reason === 'not_proven')) count.unproven += 1;
}

/** The kinds of evidence the reviewer said the file did not show. */
export function undocumented(decision: Pick<Decision, 'missing'>): EvidenceKind[] {
  return decision.missing.filter((gap) => gap.reason === 'undocumented').map((gap) => gap.kind);
}

export function buildArchive(decisions: readonly Decision[], map: TopicMap = buildTopics(decisions)): Archive {
  const counts = new Map<string, TopicCount>();
  const all = emptyCount();
  const bucket = (id: string): TopicCount => {
    const found = counts.get(id) ?? emptyCount();
    counts.set(id, found);
    return found;
  };
  for (const decision of decisions) {
    add(all, decision);
    let topic: Topic | undefined = map.topics.get(topicOf(map, decision));
    while (topic) {
      add(bucket(topic.id), decision);
      topic = topic.parent ? map.topics.get(topic.parent) : undefined;
    }
  }
  return { map, counts, all };
}

export function topicOfDecision(archive: Archive, decision: Decision): Topic {
  const topic = archive.map.topics.get(topicOf(archive.map, decision));
  if (!topic) throw new Error(`no topic for decision ${decision.key}`);
  return topic;
}

/** From the most specific level to the whole archive: this treatment, its group, everything. */
export function levels(archive: Archive, topicId: string): TopicCount[] {
  const found: TopicCount[] = [];
  let topic = archive.map.topics.get(topicId);
  while (topic) {
    const count = archive.counts.get(topic.id);
    if (count) found.push(count);
    topic = topic.parent ? archive.map.topics.get(topic.parent) : undefined;
  }
  return [...found, archive.all];
}
