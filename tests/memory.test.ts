/** What agents write in Meko has to come back the same. */
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { readAsks, readFacts, storedAsk, storedFact } from '../src/agents/facts.ts';
import { readLessons, storedConfirmation, storedLesson } from '../src/agents/lessons.ts';
import { EVIDENCE_KINDS } from '../src/core/evidence.ts';

const kind = fc.constantFrom(...EVIDENCE_KINDS);
const words = fc.stringMatching(/^[A-Za-z0-9][A-Za-z0-9 .,%/"-]{0,60}[A-Za-z0-9]$/);

describe('facts of a file', () => {
  it('come back from memory as they went in, whatever they say', () => {
    fc.assert(
      fc.property(kind, words, words, fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,20}$/), (name, detail, quote, page) => {
        const fact = { kind: name, detail, quote, page };
        expect(readFacts([{ data: storedFact(fact) }])).toEqual([fact]);
      }),
    );
  });

  it('are kept apart from what the plan’s letter asks for, and from anything else in the memory', () => {
    const ask = { kind: 'severity' as const, quote: 'please send a score', page: '01-denial' };
    const memories = [{ data: storedAsk(ask) }, { data: 'Ruth walks every day.' }, {}];
    expect(readFacts(memories)).toEqual([]);
    expect(readAsks(memories)).toEqual([{ ...ask, detail: '' }]);
  });
});

describe('lessons', () => {
  it('come back with how many patients confirmed them, the most confirmed first', () => {
    const memories = [
      { id: 'a', data: storedLesson('tried_failed', 'Ask the pharmacy.') },
      { id: 'b', data: storedLesson('imaging', 'Ask for the written report.') },
      { id: 'c', data: storedConfirmation('b') },
      { id: 'd', data: storedConfirmation('b') },
      { id: 'e', data: 'something else entirely' },
    ];
    expect(readLessons(memories)).toEqual([
      { id: 'b', kind: 'imaging', text: 'Ask for the written report.', confirmed: 2 },
      { id: 'a', kind: 'tried_failed', text: 'Ask the pharmacy.', confirmed: 0 },
    ]);
  });
});
