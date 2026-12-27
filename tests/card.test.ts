import { describe, expect, it } from 'vitest';
import { buildArchive } from '../src/core/archive.ts';
import { cardQuestion, groupByTopic, summarise, writeCard } from '../src/core/card.ts';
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

  it('opens with the question the agents ask, so that a search finds it', () => {
    expect(card.startsWith(`# ${cardQuestion(summary.name)}`)).toBe(true);
  });

  it('gives each count with a real decision number and the reviewer’s words', () => {
    expect(card).toMatch(/missing in 12 of 20 lost appeals \(60%\)/);
    expect(card).toMatch(
      /Decision MN22-\d+ \(2022\): "there is no documentation of tried_failed in the record submitted for this review"/,
    );
  });

  it('lists the guidelines reviewers relied on', () => {
    expect(card).toContain('guidelines the reviewers relied on');
  });

  it('says so when no reviewer named a missing page', () => {
    const easy = many(30, () => decision('won', { treatment: 'easydrug', present: ['lab'] }));
    const small = buildArchive(easy);
    const topic = topicOf(small.map, easy[0]);
    expect(writeCard(summarise(small, topic, easy))).toContain('No reviewer named a missing document');
  });
});
