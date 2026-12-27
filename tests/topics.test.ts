import { describe, expect, it } from 'vitest';
import { buildTopics, groupId, MIN_TOPIC, topicOf, treatmentNames } from '../src/core/topics.ts';
import { decision, many } from './helpers.ts';

describe('treatmentNames', () => {
  it.each([
    ['crisaborole [eucrisa]', ['crisaborole', 'eucrisa']],
    ['semaglutide 2.4 mg injection (Wegovy)', ['semaglutide', 'wegovy']],
    ['evolocumab [repatha sureclick 140 mg/ml]', ['evolocumab', 'repatha']],
    ['', []],
  ])('%s', (input, names) => expect(treatmentNames(input)).toEqual(names));
});

describe('buildTopics', () => {
  const rows = [
    ...many(20, () => decision('won', { treatment: 'evolocumab [repatha]' })),
    ...many(20, () => decision('lost', { treatment: 'repatha' })),
    ...many(MIN_TOPIC - 1, () => decision('lost', { treatment: 'raredrug' })),
  ];
  const map = buildTopics(rows);

  it('joins the brand and the generic name', () => {
    expect(topicOf(map, rows[0])).toBe(topicOf(map, rows[25]));
  });

  it('shows both names to people', () => {
    expect(map.topics.get(topicOf(map, rows[0]))?.name).toMatch(/Evolocumab \(Repatha\)|Repatha \(Evolocumab\)/);
  });

  it('sends a treatment with too few decisions to its group', () => {
    expect(topicOf(map, rows[45])).toBe(groupId('Pharmacy / Cardiac Rx'));
  });

  it('keeps two drugs apart when they appear together only once', () => {
    const apart = buildTopics([
      ...many(30, () => decision('won', { treatment: 'humira' })),
      ...many(30, () => decision('won', { treatment: 'enbrel' })),
      decision('won', { treatment: 'humira [enbrel]' }),
    ]);
    expect(topicOf(apart, { treatment: 'humira', group: '' })).not.toBe(
      topicOf(apart, { treatment: 'enbrel', group: '' }),
    );
  });
});
