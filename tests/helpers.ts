import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { type Archive, buildArchive } from '../src/core/archive.ts';
import type { Decision, EvidenceKind, Fix, GapReason, Outcome } from '../src/core/evidence.ts';
import { Ledger, type Query, type Row } from '../src/db/ledger.ts';
import { loadArchive } from '../src/db/load.ts';

let next = 0;

/** A decision with only what a test cares about. */
export function decision(
  outcome: Outcome,
  {
    treatment = 'evolocumab [repatha]',
    group = 'Pharmacy / Cardiac Rx',
    year = 2024,
    present = [] as EvidenceKind[],
    missing = [] as (EvidenceKind | [EvidenceKind, GapReason])[],
    fix = undefined as Fix | undefined,
    condition = 'high cholesterol',
  } = {},
): Decision {
  next += 1;
  return {
    key: `d${next}`,
    id: `MN${year % 100}-${10000 + next}`,
    year,
    outcome,
    group,
    treatment,
    condition,
    present: present.map((kind) => ({
      kind,
      detail: `${kind} shown`,
      quote: `the record shows ${kind} clearly for this patient, over a full year of care`,
    })),
    missing: missing.map((item) => {
      const [kind, reason] = typeof item === 'string' ? ([item, 'undocumented'] as const) : item;
      return {
        kind,
        reason,
        detail: `${kind} missing`,
        quote: `there is no documentation of ${kind} in the record submitted for this review`,
        page: `a note on ${kind}`,
        ...(fix ? { fix } : {}),
      };
    }),
  };
}

export const many = <T>(times: number, make: (index: number) => T): T[] =>
  Array.from({ length: times }, (_, index) => make(index));

const SCHEMA = readFileSync(new URL('../src/db/schema.sql', import.meta.url), 'utf8');

/** Real Postgres, inside the test process, holding the given decisions. */
export async function ledgerOf(decisions: readonly Decision[], archive: Archive = buildArchive(decisions)) {
  const database = new PGlite();
  await database.exec(SCHEMA);
  const query: Query = async (text, values) => (await database.query<Row>(text, values)).rows;
  await loadArchive(query, archive, decisions);
  return { ledger: new Ledger(query), query, archive };
}
