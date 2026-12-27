import { describe, expect, it } from 'vitest';
import { checkLetter, numbersIn, type Source } from '../src/core/letter.ts';

const sources: Source[] = [
  { id: 'p4', text: 'LDL cholesterol 128 mg/dL, collected October 28, 2026' },
  {
    id: 'MN25-43575',
    decision: true,
    text: '2025. The reviewer wrote: there is no documentation of a trial with ezetimibe',
  },
];
const check = (text: string, ids: string[]) => checkLetter([{ text, sources: ids }], sources)[0];

describe('checkLetter', () => {
  it('keeps a sentence whose numbers are in its source', () => {
    expect(check('My LDL was 128 mg/dL on October 28, 2026.', ['p4']).ok).toBe(true);
  });

  it.each([
    ['no source', 'I have been a loyal member.', []],
    ['unknown source p9', 'See the scan.', ['p9']],
    ['number not in the source: 182', 'My LDL was 182 mg/dL.', ['p4']],
    ['number not in the source: 128', 'My LDL was 128 mg/dL.', ['MN25-43575']],
  ])('refuses a sentence: %s', (problem, text, ids) => expect(check(text, ids)).toMatchObject({ ok: false, problem }));

  it('lets a sentence cite a decision by its number', () => {
    expect(check('In decision MN25-43575 the reviewer looked for a trial with ezetimibe.', ['MN25-43575']).ok).toBe(
      true,
    );
  });

  it.each([
    'In my appeal MN25-43575 the reviewer found no documentation.',
    'I lost appeal MN25-43575 for want of a trial with ezetimibe.',
  ])('refuses to turn another patient’s appeal into the patient’s own: %s', (text) =>
    expect(check(text, ['MN25-43575']).problem).toBe('this decision is about another patient'),
  );

  it('lets “attached” be said only of the page that was found', () => {
    const text = 'The page that was missing is now attached.';
    expect(check(text, ['p4']).ok).toBe(false);
    expect(checkLetter([{ text, sources: ['p4'] }], sources, 'p4')[0].ok).toBe(true);
  });

  it('does not treat “one injection” as a figure to verify', () => {
    expect(check('I am asking for one injection.', ['p4']).ok).toBe(true);
  });
});

describe('numbersIn', () => {
  it('reads digits, decimals, thousands and number words', () => {
    expect(numbersIn('1,234 patients, 0.05% ointment, twelve weeks')).toEqual(['1234', '0.05', '12']);
  });

  it('reads “Jan 08” and “January 8” as the same day', () => {
    expect(numbersIn('Jan 08 2026')).toEqual(numbersIn('January 8, 2026'));
  });
});
