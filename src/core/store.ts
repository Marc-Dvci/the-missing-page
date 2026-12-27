/** The counted archive as one small JSON file, used by the agents, the tests and the browser. */
import { type Archive, emptyCount, type TopicCount } from './archive.ts';
import { EVIDENCE_KINDS } from './evidence.ts';
import type { Topic } from './topics.ts';

type PackedCount = [won: number, lost: number, ...kinds: number[]];

export interface PackedArchive {
  source: { decisions: number; won: number; lost: number; lostWithGap: number; years: [number, number] };
  kinds: string[];
  all: PackedCount;
  topics: (Topic & { count: PackedCount })[];
}

function pack(count: TopicCount): PackedCount {
  return [
    count.won,
    count.lost,
    ...EVIDENCE_KINDS.flatMap((kind) => {
      const { wonShown, lostShown, lostWithout } = count.kinds[kind];
      return [wonShown, lostShown, lostWithout];
    }),
  ];
}

function unpack([won, lost, ...numbers]: PackedCount, kinds: readonly string[]): TopicCount {
  const count = emptyCount();
  count.won = won;
  count.lost = lost;
  kinds.forEach((kind, index) => {
    const [wonShown, lostShown, lostWithout] = numbers.slice(index * 3, index * 3 + 3);
    if (Object.hasOwn(count.kinds, kind))
      count.kinds[kind as keyof TopicCount['kinds']] = { wonShown, lostShown, lostWithout };
  });
  return count;
}

export function packArchive(archive: Archive, source: PackedArchive['source']): PackedArchive {
  return {
    source,
    kinds: EVIDENCE_KINDS,
    all: pack(archive.all),
    topics: [...archive.map.topics.values()].flatMap((topic) => {
      const count = archive.counts.get(topic.id);
      return count ? [{ ...topic, count: pack(count) }] : [];
    }),
  };
}

export function unpackArchive(packed: PackedArchive): Archive {
  const topics = new Map<string, Topic>();
  const lookup = new Map<string, string>();
  const counts = new Map<string, TopicCount>();
  for (const { count, ...topic } of packed.topics) {
    topics.set(topic.id, topic);
    counts.set(topic.id, unpack(count, packed.kinds));
    for (const name of topic.names) lookup.set(name, topic.id);
  }
  return { map: { topics, lookup }, counts, all: unpack(packed.all, packed.kinds) };
}
