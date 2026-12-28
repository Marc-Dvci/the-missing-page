import { describe, expect, it } from 'vitest';
import { archiveUntil, byAgents, byCounting, casesFrom, score } from '../src/core/evaluate.ts';
import { minimise } from '../src/core/minimise.ts';
import { learnWeights, rowsUntil } from '../src/core/train.ts';
import { adjustments, features, type Weights, weigh, wordsIn } from '../src/core/weigh.ts';
import { decision, many } from './helpers.ts';

const weights: Weights = {
  kinds: ['lab', 'imaging'],
  topics: { mri: [0, 69] },
  shows: { diagnosis: [-20, 0] },
  words: { knee: [0, 100], pain: [50, 0] },
};
const patient = { topic: 'mri', treatment: 'MRI', condition: '', shown: [] };

describe('weigh', () => {
  it('takes each word of three letters once', () => {
    expect(wordsIn('Botox [onabotulinumtoxinA] 155 U', 'Botox, for migraine')).toEqual([
      'botox',
      'onabotulinumtoxina',
      '155',
      'for',
      'migraine',
    ]);
  });

  it('adds up the treatment, what the file shows and the words, which share one voice', () => {
    const added = adjustments(weights, { ...patient, condition: 'Knee pain since May', shown: ['diagnosis'] });
    expect(added.get('imaging')).toBeCloseTo(0.69 + 1 / Math.sqrt(2), 12);
    expect(added.get('lab')).toBeCloseTo(-0.2 + 0.5 / Math.sqrt(2), 12);
  });

  it('adds nothing for a treatment, a kind or a word it never learned', () => {
    const added = adjustments(weights, { topic: 'moon-dust', treatment: 'x', condition: 'dust', shown: ['plan'] });
    expect([...added.values()]).toEqual([0, 0]);
    expect(adjustments(weights, { ...patient, treatment: 'constructor' }).get('lab')).toBe(0);
  });

  it('moves a kind up when the patient makes it likelier, and keeps the count beside it', () => {
    const counts = [
      { kind: 'lab', share: 0.2, lostWithout: 20 },
      { kind: 'imaging', share: 0.15, lostWithout: 15 },
    ] as const;
    expect(weigh(counts, new Map()).map((row) => row.kind)).toEqual(['lab', 'imaging']);
    const [first] = weigh(counts, adjustments(weights, patient));
    expect(first).toMatchObject({ kind: 'imaging', share: 0.15, lostWithout: 15 });
  });

  it('names every weight as the database does', () => {
    expect(features(weights).map(([name]) => name)).toEqual([
      'treatment mri',
      'shows diagnosis',
      'word knee',
      'word pain',
    ]);
  });
});

describe('minimise', () => {
  it('finds the lowest point of a bowl', () => {
    const [x, y] = minimise(2, (at, slope) => {
      slope[0] = 2 * (at[0] - 3) + at[1];
      slope[1] = 20 * (at[1] + 1) + at[0];
      return (at[0] - 3) ** 2 + 10 * (at[1] + 1) ** 2 + at[0] * at[1];
    });
    expect(2 * (x - 3) + y).toBeCloseTo(0, 3);
    expect(20 * (y + 1) + x).toBeCloseTo(0, 3);
  });

  it('stays where it is on flat ground', () => {
    expect([...minimise(3, () => 4)]).toEqual([0, 0, 0]);
  });
});

describe('learning', () => {
  // For the same scan, reviewers miss the report when it is a knee and the exercises when it is a back.
  const scans = (year: number, times: number) =>
    many(times, (index) =>
      decision('lost', {
        year,
        treatment: 'mri',
        group: 'Imaging / MRI',
        condition: index % 2 ? 'knee injury' : 'back pain',
        missing: [index % 2 ? 'imaging' : 'conservative'],
        fix: 'document',
      }),
    );
  const past = [2018, 2019, 2020, 2021].flatMap((year) => scans(year, 40));
  const later = casesFrom(scans(2025, 20), { from: 2025, fixable: true });
  const archive = archiveUntil(past, 2024);
  const learned = learnWeights(rowsUntil(past, 2024), archive);

  it('tells apart two patients whom the count alone treats alike', () => {
    expect(score(later, byCounting(archive)).first).toBe(0.5);
    expect(score(later, byAgents(archive, learned)).first).toBe(1);
  });

  it('gives the same weights every time, in whole hundredths', () => {
    expect(learnWeights(rowsUntil(past, 2024), archive)).toEqual(learned);
    expect(features(learned).every(([, row]) => row.every(Number.isInteger))).toBe(true);
  });

  it('sees an appeal beside the years before it only', () => {
    const [row] = rowsUntil(past, 2019).filter(({ year }) => year === 2019);
    const [same] = rowsUntil(past, 2021).filter(({ year }) => year === 2019);
    expect(row).toEqual(same);
    expect(rowsUntil(past, 2018)).toEqual([]);
  });

  it('listens to the readings beside the count', () => {
    const agents = byAgents(archive, learned, () => ({ card: ['lab', 'dose'], alone: ['lab'] }));
    expect(agents(later[0]).slice(0, 3)).toContain('lab');
  });
});
