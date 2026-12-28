import { describe, expect, it } from 'vitest';
import { buildArchive, levels, undocumented } from '../src/core/archive.ts';
import { EVIDENCE_KINDS, type EvidenceKind, MEDICINE_KINDS } from '../src/core/evidence.ts';
import { missingPages, settle } from '../src/core/gap.ts';
import { packArchive, packIndex, unpackArchive, unpackIndex } from '../src/core/store.ts';
import { topicOf } from '../src/core/topics.ts';
import { decision, many } from './helpers.ts';

const rows = [
  ...many(30, () => decision('won', { present: ['tried_failed', 'lab'] })),
  ...many(20, () => decision('lost', { present: ['lab'], missing: ['tried_failed'] })),
  ...many(5, () => decision('lost', { missing: ['imaging', ['severity', 'not_met']] })),
  ...many(40, () =>
    decision('lost', { treatment: 'knee mri', group: 'Diag Imag & Screen / MRI', missing: ['conservative'] }),
  ),
];
const archive = buildArchive(rows);
const topic = topicOf(archive.map, rows[0]);

describe('buildArchive', () => {
  it('counts wins, losses and evidence for one treatment', () => {
    const count = archive.counts.get(topic);
    expect(count).toMatchObject({ won: 30, lost: 25 });
    expect(count?.kinds.tried_failed).toEqual({ wonShown: 30, lostShown: 0, lostWithout: 20, never: 0 });
  });

  it('counts a rule that is not met as something no page can fix', () => {
    expect(archive.counts.get(topic)?.kinds.severity.lostWithout).toBe(0);
    expect(undocumented(rows[50])).toEqual(['imaging']);
  });

  it('adds every decision to its group and to the whole archive', () => {
    expect(levels(archive, topic).map((count) => count.won + count.lost)).toEqual([55, 55, 95]);
  });

  it('knows nothing about an unknown topic beyond the whole archive', () => {
    expect(levels(archive, 'nothing-here')).toEqual([archive.all]);
  });
});

describe('missingPages', () => {
  it('names the page most often missing from the lost files', () => {
    expect(missingPages(archive, topic, ['lab'])[0].kind).toBe('tried_failed');
  });

  it('never names what the file already shows', () => {
    const kinds = missingPages(archive, topic, ['tried_failed', 'lab']).map((item) => item.kind);
    expect(kinds).not.toContain('tried_failed');
    expect(kinds[0]).toBe('imaging');
  });

  it('never asks a patient for a guideline or a study', () => {
    const kinds = missingPages(archive, topic, []).map((item) => item.kind);
    for (const kind of MEDICINE_KINDS) expect(kinds).not.toContain(kind);
  });

  it('has nothing left to ask when the file shows everything', () => {
    expect(missingPages(archive, topic, EVIDENCE_KINDS)).toEqual([]);
  });

  it('answers differently for a different treatment', () => {
    expect(missingPages(archive, topicOf(archive.map, rows[60]), [])[0].kind).toBe('conservative');
  });

  it('gives the same answer every time', () => {
    expect(missingPages(archive, topic, ['lab'])).toEqual(missingPages(archive, topic, ['lab']));
  });
});

describe('settle', () => {
  const row = (kind: EvidenceKind, score: number, lostWithout = 5) => ({ kind, share: 0.1, score, lostWithout });
  const weighed = [row('lab', -1), row('plan', -1.4), row('dose', -4), row('imaging', -4.2)];
  const order = (rows: { kind: EvidenceKind }[]) => rows.map(({ kind }) => kind);

  it('keeps the order of the count when nobody reads', () => {
    expect(order(settle(weighed))).toEqual(['lab', 'plan', 'dose', 'imaging']);
  });

  it('lets a reading change the first answer when the count allows it', () => {
    expect(order(settle(weighed, { card: ['plan'], alone: [] }))[0]).toBe('plan');
    expect(order(settle(weighed, { card: ['imaging'], alone: [] }))[0]).toBe('lab');
  });

  it('hears the reading with the card louder than the one without it', () => {
    expect(order(settle(weighed, { card: ['plan'], alone: ['lab'] }))[0]).toBe('plan');
  });

  it('brings a kind into the three when both readings name it', () => {
    expect(order(settle(weighed, { card: ['imaging'], alone: ['imaging'] })).slice(0, 3)).toContain('imaging');
  });

  it('puts first only what a reviewer of this treatment has missed', () => {
    expect(order(settle([row('dose', 0, 0), row('lab', -1), row('plan', -2)]))).toEqual(['lab', 'dose', 'plan']);
    expect(order(settle([row('dose', 0, 0), row('lab', -1, 0)]))).toEqual(['dose', 'lab']);
    expect(settle([])).toEqual([]);
  });
});

describe('the packed archive', () => {
  it('gives the same answers after a round trip through JSON', () => {
    const packed = packArchive(archive, {
      decisions: 95,
      won: 30,
      lost: 65,
      lostWithGap: 65,
      years: [2024, 2024],
      recent: { from: 2021, lost: 65, withGap: 65, fixable: 60 },
    });
    const back = unpackArchive(JSON.parse(JSON.stringify(packed)));
    expect(missingPages(back, topic, ['lab'])).toEqual(missingPages(archive, topic, ['lab']));
    expect(topicOf(back.map, { treatment: 'repatha', group: '' })).toBe(topic);
  });
});

it('the light index finds every treatment the archive knows, by every name, with the same number of appeals', () => {
  const index = unpackIndex(JSON.parse(JSON.stringify(packIndex(archive))));
  expect([...index.lookup]).toEqual([...archive.map.lookup]);
  expect([...index.topics.keys()]).toEqual([...archive.map.topics.keys()]);
  for (const { id, decided, parent } of index.topics.values()) {
    const count = archive.counts.get(id);
    expect(decided).toBe((count?.won ?? 0) + (count?.lost ?? 0));
    expect(parent).toBe(archive.map.topics.get(id)?.parent);
  }
});
