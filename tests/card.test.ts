import { describe, expect, it } from 'vitest';
import { buildArchive } from '../src/core/archive.ts';
import { cardTitle, closest, groupByTopic, memoryQuestion, namedIn, summarise, writeCard } from '../src/core/card.ts';
import { topicOf } from '../src/core/topics.ts';
import { decision, many } from './helpers.ts';

const rows = [
  ...many(30, (index) => decision('won', { year: 2015 + (index % 5), present: ['tried_failed', 'guideline'] })),
  ...many(12, () => decision('lost', { year: 2022, missing: ['tried_failed'] })),
  ...many(8, () => decision('lost', { year: 2023, missing: [['severity', 'not_met']] })),
];
const archive = buildArchive(rows);
const id = topicOf(archive.map, rows[0]);
const summary = summarise(archive, id, groupByTopic(archive, rows).get(id) ?? []);

describe('summarise', () => {
  it('counts what the archive counts', () => {
    expect(summary).toMatchObject({ won: 30, lost: 20, lostWithGap: 12, years: [2015, 2023] });
    expect(summary.kinds[0]).toMatchObject({ kind: 'tried_failed', lostWithout: 12, wonShown: 30 });
  });

  it('keeps a few decisions as examples, with the page that would have helped', () => {
    expect(summary.kinds[0].gaps).toHaveLength(12);
    expect(summary.kinds[0].gaps[0]).toMatchObject({ page: 'a note on tried_failed', year: 2022 });
  });

  it('refuses a topic it does not know', () => {
    expect(() => summarise(archive, 'nothing', [])).toThrow(/no topic nothing/);
  });
});

describe('writeCard', () => {
  const card = writeCard(summary);

  it('has one heading, the title, because Meko cuts a document at every heading', () => {
    expect(card.startsWith(`# ${cardTitle(summary.name)}\n\n`)).toBe(true);
    expect(card.match(/^#/gm)).toHaveLength(1);
  });

  it('says in how many appeals the step had never been taken', () => {
    const never = many(4, () => decision('lost', { missing: ['tried_failed'], fix: 'step' }));
    const small = buildArchive([...rows, ...never]);
    expect(writeCard(summarise(small, id, [...rows, ...never]))).toContain(
      'In 4 of those, the step had never been taken.',
    );
  });

  it('gives each count with a real decision number and the reviewer’s words', () => {
    expect(card).toMatch(/missing in 12 of 20 lost appeals \(60%\)/);
    expect(card).toMatch(
      /Decision MN22-\d+ \(2022\): "there is no documentation of tried_failed in the record submitted for this review"/,
    );
  });

  it('lists the guidelines reviewers relied on', () => {
    expect(card).toContain('Guidelines the reviewers relied on');
  });

  it('says so when no reviewer named a missing page', () => {
    const easy = many(30, () => decision('won', { treatment: 'easydrug', present: ['lab'] }));
    const small = buildArchive(easy);
    const topic = topicOf(small.map, easy[0]);
    expect(writeCard(summarise(small, topic, easy))).toContain('No reviewer named a missing document');
  });
});

describe('memoryQuestion', () => {
  it('asks in the patient’s words, and names the family of a rare treatment', () => {
    expect(memoryQuestion('Repatha', 'high LDL')).toContain('refused Repatha for high LDL. What did the files');
    expect(memoryQuestion('Xembify', '', 'Immune medicines')).toContain('refused Xembify (Immune medicines). What');
  });
});

describe('namedIn', () => {
  it('counts the lost appeals whose reviewer named the thing', () => {
    expect(namedIn(summary, 'tried_failed', 'Documentation')).toBe(12);
    expect(namedIn(summary, 'tried_failed', 'moon dust')).toBe(0);
    expect(namedIn(summary, 'network', 'documentation')).toBe(0);
  });
});

describe('closest', () => {
  const example = (quote: string, condition: string, fix?: 'document' | 'step' | 'none') => ({
    id: quote,
    year: 2024,
    condition,
    detail: '',
    quote,
    ...(fix ? { fix } : {}),
  });

  it('puts first the decisions that name the thing, then those a document could have changed', () => {
    const found = [
      example('no scan', 'migraine', 'none'),
      example('no record', 'migraine'),
      example('no ezetimibe', 'gout'),
    ];
    expect(closest(found, 'migraine', 'Ezetimibe').map((item) => item.quote)).toEqual([
      'no ezetimibe',
      'no record',
      'no scan',
    ]);
  });
});
