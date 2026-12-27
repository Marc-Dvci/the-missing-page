/** The counted archive as one small JSON file, used by the agents, the tests and the browser. */
import { type Archive, emptyCount, type TopicCount } from './archive.ts';
import { EVIDENCE_KINDS } from './evidence.ts';
import type { Topic } from './topics.ts';

type PackedCount = [won: number, lost: number, unproven: number, ...kinds: number[]];

export interface PackedArchive {
  source: {
    decisions: number;
    won: number;
    lost: number;
    lostWithGap: number;
    years: [number, number];
    /** Appeals lost since `from`, those that named something missing, and those a document could have answered. */
    recent: { from: number; lost: number; withGap: number; fixable: number };
  };
  kinds: string[];
  all: PackedCount;
  topics: (Topic & { count: PackedCount })[];
}

function pack(count: TopicCount): PackedCount {
  return [
    count.won,
    count.lost,
    count.unproven,
    ...EVIDENCE_KINDS.flatMap((kind) => {
      const { wonShown, lostShown, lostWithout, never } = count.kinds[kind];
      return [wonShown, lostShown, lostWithout, never];
    }),
  ];
}

function unpack([won, lost, unproven, ...numbers]: PackedCount, kinds: readonly string[]): TopicCount {
  const count = emptyCount();
  count.won = won;
  count.lost = lost;
  count.unproven = unproven;
  kinds.forEach((kind, index) => {
    const [wonShown, lostShown, lostWithout, never] = numbers.slice(index * 4, index * 4 + 4);
    if (Object.hasOwn(count.kinds, kind))
      count.kinds[kind as keyof TopicCount['kinds']] = { wonShown, lostShown, lostWithout, never };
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
