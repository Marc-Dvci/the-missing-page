import type { Decision, EvidenceKind, GapReason, Outcome } from '../src/core/evidence.ts';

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
    condition = 'high cholesterol',
  } = {},
): Decision {
  next += 1;
  return {
    id: `MN${year % 100}-${10000 + next}`,
    year,
    outcome,
    group,
    treatment,
    condition,
    present: present.map((kind) => ({
      kind,
      detail: `${kind} shown`,
      quote: `the record shows ${kind} clearly for this patient`,
    })),
    missing: missing.map((item) => {
      const [kind, reason] = typeof item === 'string' ? ([item, 'undocumented'] as const) : item;
      return {
        kind,
        reason,
        detail: `${kind} missing`,
        quote: `there is no documentation of ${kind} in the record`,
        page: `a note on ${kind}`,
      };
    }),
  };
}

export const many = <T>(times: number, make: (index: number) => T): T[] =>
  Array.from({ length: times }, (_, index) => make(index));
