import { describe, expect, it } from 'vitest';
import { archiveUntil, byCounting, byHabit, casesFrom, score } from '../src/core/evaluate.ts';
import { decision, many } from './helpers.ts';

const past = [
  ...many(30, () => decision('won', { year: 2020, present: ['tried_failed'] })),
  ...many(30, () => decision('lost', { year: 2020, missing: ['tried_failed'] })),
  ...many(60, () =>
    decision('lost', { year: 2020, treatment: 'knee mri', group: 'Imaging / MRI', missing: ['conservative'] }),
  ),
];
const later = [
  decision('lost', { year: 2025, missing: ['tried_failed'] }),
  decision('lost', { year: 2025, missing: [['severity', 'not_met']] }),
  decision('lost', { year: 2025, missing: ['guideline'] }),
  decision('won', { year: 2025, present: ['lab'] }),
];

describe('the held-out test', () => {
  it('uses only lost appeals where a page could have helped', () => {
    expect(casesFrom([...past, ...later], { from: 2025 })).toHaveLength(1);
  });

  it('can keep only what a document could have answered', () => {
    const read = [
      decision('lost', { year: 2025, missing: ['lab'], fix: 'document' }),
      decision('lost', { year: 2025, missing: ['lab'], fix: 'none' }),
    ];
    expect(casesFrom(read, { from: 2025, fixable: true }).map((item) => item.decision)).toEqual([read[0]]);
  });

  it('builds an archive that has never seen the test years', () => {
    expect(archiveUntil([...past, ...later], 2024).all.lost).toBe(90);
  });

  it('beats habit when treatments differ', () => {
    const cases = casesFrom(later, { from: 2025 });
    const archive = archiveUntil(past, 2024);
    expect(score(cases, byCounting(archive))).toEqual({ cases: 1, first: 1, firstThree: 1 });
    expect(score(cases, byHabit(archive)).first).toBe(0);
  });

  it('counts an answer in second or third place only in the wider score', () => {
    const cases = casesFrom(later, { from: 2025 });
    expect(score(cases, () => ['lab', 'tried_failed'])).toMatchObject({ first: 0, firstThree: 1 });
    expect(score(cases, () => ['lab', 'plan', 'dose', 'tried_failed'])).toMatchObject({ firstThree: 0 });
  });
});
