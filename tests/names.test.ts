import { describe, expect, it } from 'vitest';
import { sameTreatment, shownGroup, shownName } from '../src/core/names.ts';
import { SHARDS, shardOf } from '../src/core/shards.ts';
import { buildTopics, findTopic } from '../src/core/topics.ts';
import { decision, many } from './helpers.ts';

describe('shownGroup', () => {
  it.each([
    ['Mental Health / RTC/ Admit', 'Mental health: residential treatment, admission'],
    ['Diag Imag & Screen / MRI', 'Imaging and tests: MRI'],
    ['Pain Management / Viscosupp Injection', 'Pain treatment: knee injection'],
    ['Pharmacy / Other', 'Medicine, other'],
    ['Something New / Rare Thing', 'Something New: rare thing'],
  ])('%s becomes %s', (group, name) => expect(shownGroup(group)).toBe(name));
});

describe('shownName', () => {
  it('uses the written name when there is one', () => expect(shownName('speech', 'speech')).toBe('Speech therapy'));
  it('puts the brand in brackets', () =>
    expect(shownName('evolocumab', 'evolocumab', 'repatha')).toBe('Evolocumab (Repatha)'));
});

describe('sameTreatment', () => {
  it('joins names that mean one treatment', () => expect(sameTreatment('emergency department')).toBe('emergency room'));
  it('leaves other names alone', () => expect(sameTreatment('evolocumab')).toBe('evolocumab'));
});

describe('findTopic', () => {
  const map = buildTopics([
    ...many(25, () => decision('lost', { treatment: 'mri' })),
    ...many(25, () => decision('lost', { treatment: 'mri breast' })),
    ...many(25, () => decision('lost', { treatment: 'emergency room' })),
  ]);
  it.each([
    ['MRI', 'mri'],
    ['MRI of the lumbar spine without contrast', 'mri'],
    ['bilateral MRI breast', 'mri-breast'],
    ['emergency department visit', 'emergency-room'],
    ['moon dust', null],
  ])('%s leads to %s', (words, id) => expect(findTopic(map, words)).toBe(id));
});

describe('shardOf', () => {
  it('spreads decision numbers over all the files, always the same way', () => {
    const files = many(6000, (index) => shardOf(`MN${10 + (index % 17)}-${10_000 + index * 7}`));
    expect(new Set(files).size).toBe(SHARDS);
    expect(shardOf('MN19-30486')).toBe(shardOf('MN19-30486'));
  });
});
