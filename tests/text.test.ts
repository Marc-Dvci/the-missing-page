import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { cleanFindings, decodeEntities, normalise, quoteIsIn, saysUndocumented } from '../src/core/text.ts';

describe('decodeEntities', () => {
  it.each([
    ['patient&#8217;s', 'patient’s'],
    ['&#x2019;', '’'],
    ['A &amp; B &lt;5', 'A & B <5'],
    ['&unknown;', '&unknown;'],
  ])('%s becomes %s', (input, output) => expect(decodeEntities(input)).toBe(output));
});

describe('cleanFindings', () => {
  it('drops the headings and the reviewer’s credentials', () => {
    const text =
      'Findings:  The physician reviewer found that Nature of Statutory Criteria/Case Summary: The patient asked for Wegovy.Credentials/Qualifications: The reviewer is board certified.';
    expect(cleanFindings(text)).toBe('The patient asked for Wegovy.');
  });

  it('keeps a decision that has no headings as it is', () => {
    expect(cleanFindings('A 51-year-old  enrollee\nrequested care.')).toBe('A 51-year-old enrollee requested care.');
  });
});

describe('quoteIsIn', () => {
  const source =
    'The patient’s records do not document that treatment with TCIs has been attempted. LDL was 128 mg/dL.';

  it('accepts the exact words with other typography', () => {
    expect(quoteIsIn("The patient's records do not document", source)).toBe(true);
  });

  it('refuses words the reviewer never wrote', () => {
    expect(quoteIsIn('the patient tried TCIs without success', source)).toBe(false);
  });

  it('refuses a changed number', () => {
    expect(quoteIsIn('LDL was 182 mg/dL', source)).toBe(false);
  });

  it('refuses quotes too short to prove anything', () => {
    expect(quoteIsIn('LDL was', source)).toBe(false);
  });

  it('finds any run of three or more words taken from the text', () => {
    const words = source.split(' ');
    fc.assert(
      fc.property(fc.nat(words.length - 3), fc.integer({ min: 3, max: 8 }), (start, length) => {
        const quote = words.slice(start, start + length).join(' ');
        fc.pre(normalise(quote).split(' ').length >= 3);
        return quoteIsIn(quote, source);
      }),
    );
  });
});

describe('saysUndocumented', () => {
  it.each([
    'the records submitted for review do not document that treatment with TCIs has been attempted',
    'there is a lack of documentation of the patient presenting with uveitis',
    'It is unclear from the documentation how long the patient continued',
    'There is no documentation of a trial with ezetimibe',
    'the provider failed to describe the goals of treatment',
    'treatment plan does not include baseline data',
  ])('yes: %s', (quote) => expect(saysUndocumented(quote)).toBe(true));

  it.each([
    'Several other standard treatments are available',
    'The patient’s BMI is 27.7, which is below the threshold',
    'this drug is approved for adults aged 18 years and older',
  ])('no: %s', (quote) => expect(saysUndocumented(quote)).toBe(false));
});
