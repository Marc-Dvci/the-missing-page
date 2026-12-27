/** The SQL runs on real Postgres here, and on YugabyteDB in CI. It must agree with the counting the browser does. */
import { describe, expect, it } from 'vitest';
import type { EvidenceKind } from '../src/core/evidence.ts';
import { missingPages } from '../src/core/gap.ts';
import { decision, ledgerOf, many } from './helpers.ts';

const decisions = [
  ...many(30, (index) => decision('lost', { missing: index % 3 ? ['tried_failed'] : ['lab'], present: ['diagnosis'] })),
  ...many(12, () => decision('won', { present: ['tried_failed', 'diagnosis'] })),
  ...many(9, () => decision('lost', { treatment: 'raredrug', missing: ['severity', ['lab', 'not_met']] })),
  ...many(40, () =>
    decision('lost', { treatment: 'mri', group: 'Imaging / MRI', missing: ['conservative', 'guideline'] }),
  ),
];
const { ledger, archive, query } = await ledgerOf(decisions);
const topics = [...archive.map.topics.keys()];

describe('rank', () => {
  it.each(
    topics.flatMap(
      (id) =>
        [
          [id, []],
          [id, ['lab', 'diagnosis']],
        ] as [string, EvidenceKind[]][],
    ),
  )('gives the same shares as the browser for %s with %j shown', async (id, shown) => {
    const { ranked } = await ledger.rank(id, shown);
    const counted = missingPages(archive, id, shown).filter((item) => ranked.some((row) => row.kind === item.kind));
    expect(ranked.map((item) => item.kind)).toEqual(counted.map((item) => item.kind));
    ranked.forEach((item, index) => {
      expect(item.share).toBeCloseTo(counted[index].share, 12);
    });
  });

  it('counts the lost files behind the first answer', async () => {
    const { ranked, lost, statement } = await ledger.rank('evolocumab', []);
    expect([ranked[0].kind, ranked[0].lostWithout, lost]).toEqual(['tried_failed', 20, 30]);
    expect(statement).toMatchObject({ purpose: 'count what lost files lacked', rows: ranked.length });
  });

  it('never suggests what the file already shows, nor general medicine', async () => {
    const { ranked } = await ledger.rank('mri', ['conservative']);
    expect(ranked.map((item) => item.kind)).not.toContain('conservative');
    expect(ranked.map((item) => item.kind)).not.toContain('guideline');
  });
});

describe('alike', () => {
  it('separates lost files with the hole from won files with the page', async () => {
    const lost = await ledger.alike('evolocumab', 'tried_failed', 'lost', ['diagnosis']);
    const won = await ledger.alike('evolocumab', 'tried_failed', 'won', ['diagnosis']);
    expect(lost.found).toHaveLength(3);
    expect(lost.found.every((item) => !item.won && item.page === 'a note on tried_failed')).toBe(true);
    expect(won.found.every((item) => item.won && item.inCommon === 1)).toBe(true);
  });

  it('puts the same condition first', async () => {
    const mixed = await ledgerOf([
      ...many(25, () => decision('lost', { missing: ['tried_failed'], condition: 'high cholesterol', year: 2026 })),
      decision('lost', { missing: ['tried_failed'], condition: 'coronary artery disease', year: 2019 }),
    ]);
    const { found } = await mixed.ledger.alike(
      'evolocumab',
      'tried_failed',
      'lost',
      [],
      'Coronary artery disease, stent',
    );
    expect(found[0].condition).toBe('coronary artery disease');
  });

  it('finds nothing for a treatment nobody appealed', async () => {
    expect((await ledger.alike('moon-dust', 'lab', 'lost', [])).found).toEqual([]);
  });
});

describe('naming', () => {
  it('counts lost appeals, not remarks, and only for this treatment', async () => {
    expect((await ledger.naming('evolocumab', 'tried_failed', 'Documentation of tried_failed')).times).toBe(20);
    expect((await ledger.naming('evolocumab', 'tried_failed', 'moon dust')).times).toBe(0);
    expect((await ledger.naming('mri', 'tried_failed', 'documentation')).times).toBe(0);
  });

  it('puts the decisions that name the thing first', async () => {
    const mixed = await ledgerOf([
      ...many(25, () => decision('lost', { missing: ['tried_failed'], year: 2026 })),
      decision('lost', { missing: ['tried_failed'], year: 2019, condition: 'x' }),
    ]);
    await mixed.query(
      `UPDATE finding SET quote = 'the record does not say that ezetimibe was ever tried by this patient' WHERE decision IN (SELECT key FROM decision WHERE year = 2019)`,
      [],
    );
    const { found } = await mixed.ledger.alike('evolocumab', 'tried_failed', 'lost', [], '', 'ezetimibe');
    expect(found[0].year).toBe(2019);
  });

  it('never shows a lost file that no document could have saved', async () => {
    const mixed = await ledgerOf(
      many(26, (index) => decision('lost', { missing: ['tried_failed'], fix: index ? 'none' : 'document' })),
    );
    expect((await mixed.ledger.alike('evolocumab', 'tried_failed', 'lost', [])).found).toHaveLength(1);
  });
});

describe('loading', () => {
  it('stores every decision and finding once, even when it runs twice', async () => {
    const count = async (table: string) => Number((await query(`SELECT count(*) FROM ${table}`, []))[0].count);
    expect(await count('decision')).toBe(decisions.length);
    expect(await count('finding')).toBe(
      decisions.reduce((sum, item) => sum + item.present.length + item.missing.length, 0),
    );
  });
});
