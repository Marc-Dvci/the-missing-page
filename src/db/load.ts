/** Writes the archive into Postgres, in batches. */
import { type Archive, topicOfDecision } from '../core/archive.ts';
import type { Decision } from '../core/evidence.ts';
import { features, type Weights } from '../core/weigh.ts';
import type { Query } from './ledger.ts';

const BATCH = 2000;

async function insert(query: Query, table: string, columns: [name: string, type: string][], rows: unknown[][]) {
  const names = columns.map(([name]) => name).join(', ');
  const arrays = columns.map(([, type], index) => `$${index + 1}::${type}[]`).join(', ');
  for (let at = 0; at < rows.length; at += BATCH) {
    const batch = rows.slice(at, at + BATCH);
    await query(
      `INSERT INTO ${table} (${names}) SELECT * FROM unnest(${arrays}) ON CONFLICT DO NOTHING`,
      columns.map((_, index) => batch.map((row) => row[index])),
    );
  }
}

/** Writes what was learned from the archive, in place of what was learned before. */
export async function loadWeights(query: Query, weights: Weights): Promise<void> {
  await query('DELETE FROM weight', []);
  await insert(
    query,
    'weight',
    [
      ['feature', 'text'],
      ['kind', 'text'],
      ['hundredths', 'int'],
    ],
    features(weights).flatMap(([feature, row]) =>
      row.flatMap((value, index) => (value === 0 ? [] : [[feature, weights.kinds[index], value]])),
    ),
  );
}

export async function loadArchive(query: Query, archive: Archive, decisions: readonly Decision[]): Promise<void> {
  const topics = [...archive.map.topics.values()].sort((a, b) => Number(a.parent !== null) - Number(b.parent !== null));
  await insert(
    query,
    'treatment',
    [
      ['id', 'text'],
      ['name', 'text'],
      ['parent', 'text'],
    ],
    topics.map((topic) => [topic.id, topic.name, topic.parent]),
  );
  await insert(
    query,
    'decision',
    [
      ['key', 'text'],
      ['reference', 'text'],
      ['year', 'int'],
      ['won', 'boolean'],
      ['treatment', 'text'],
      ['category', 'text'],
      ['condition', 'text'],
    ],
    decisions.map((decision) => {
      const topic = topicOfDecision(archive, decision);
      return [
        decision.key,
        decision.id,
        decision.year,
        decision.outcome === 'won',
        topic.id,
        topic.parent ?? topic.id,
        decision.condition,
      ];
    }),
  );
  await insert(
    query,
    'finding',
    [
      ['decision', 'text'],
      ['place', 'int'],
      ['kind', 'text'],
      ['gap', 'text'],
      ['fix', 'text'],
      ['detail', 'text'],
      ['quote', 'text'],
      ['page', 'text'],
    ],
    decisions.flatMap((decision) => [
      ...decision.present.map((item, index) => [
        decision.key,
        index,
        item.kind,
        null,
        null,
        item.detail,
        item.quote,
        null,
      ]),
      ...decision.missing.map((item, index) => [
        decision.key,
        decision.present.length + index,
        item.kind,
        item.reason,
        item.fix ?? null,
        item.detail,
        item.quote,
        item.page ?? null,
      ]),
    ]),
  );
}
