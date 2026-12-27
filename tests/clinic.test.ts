import { afterEach, describe, expect, it, vi } from 'vitest';
import { fileOf, huntPage } from '../src/agents/clinic.ts';
import { modelAnswer } from './stand-in.ts';

const config = { baseUrl: 'https://model.example/v1', apiKey: 'k', model: 'clinic' };
const files = new Set(['fills', 'billing']);
const passage = (id: string) => `Section: Some title, file ${id}\n\nEzetimibe.`;

/** The model answers in turn, and every prompt is kept. */
function replies(...answers: unknown[]): string[] {
  const prompts: string[] = [];
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) =>
    modelAnswer(init, (_system, user) => {
      prompts.push(user);
      return answers[Math.min(prompts.length, answers.length) - 1];
    }),
  );
  return prompts;
}

afterEach(() => vi.unstubAllGlobals());

describe('huntPage', () => {
  it('searches until a page it has seen proves the point', async () => {
    replies({ search: 'visit note' }, { search: 'fill history' }, { file: 'fills', why: 'It shows the drug.' });
    const search = vi.fn(async (words: string) =>
      words === 'fill history' ? [passage('fills')] : [passage('billing')],
    );
    const found = await huntPage({ request: 'x', lessons: [], search, files, config });
    expect(found).toEqual({
      file: 'fills',
      why: 'It shows the drug.',
      searches: [
        { words: 'visit note', found: ['billing'] },
        { words: 'fill history', found: ['fills'] },
      ],
    });
  });

  it('does not accept a file it has never seen, or one of another patient', async () => {
    replies({ file: 'fills', search: 'records' });
    const search = vi.fn(async () => [passage('someone-else')]);
    const found = await huntPage({ request: 'x', lessons: [], search, files, most: 2, config });
    expect(found.file).toBe('');
    expect(found.searches).toEqual([
      { words: 'records', found: [] },
      { words: 'records', found: [] },
    ]);
  });

  it('reads the lessons of earlier patients before the first search', async () => {
    const prompts = replies({ search: '' });
    await huntPage({ request: 'x', lessons: ['Ask the pharmacy.'], search: async () => [], files, config });
    expect(prompts[0]).toContain('Lessons from earlier patients:\n- Ask the pharmacy.');
  });
});

describe('fileOf', () => {
  it('reads the file name in a passage’s title', () => {
    expect(fileOf(passage('pharmacy-history'))).toBe('pharmacy-history');
    expect(fileOf('nothing here')).toBe('');
  });
});
