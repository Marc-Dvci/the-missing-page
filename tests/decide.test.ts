import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decide } from '../src/agents/decide.ts';
import { modelAnswer } from './stand-in.ts';

/** The Examiner asks for a record that carries this name; the archive answers with these counts. */
function deciding(term: string, reviewers: Record<string, number> | ((kind: string, name: string) => Promise<number>)) {
  const ranked = [{ kind: 'tried_failed', document: 'The pharmacy record.', term, why: 'It shows the trial.' }];
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => modelAnswer(init, () => ({ notes: '', ranked })));
  return decide({
    request: 'Botox',
    condition: 'chronic migraine',
    facts: [],
    model: 'test-model',
    counts: [{ kind: 'tried_failed', share: 0.25, lostWithout: 58 }],
    naming: typeof reviewers === 'function' ? reviewers : async (_, name) => reviewers[name] ?? 0,
  });
}

beforeEach(() => {
  vi.stubEnv('MODEL_API_KEY', 'k');
  vi.stubEnv('MODEL_BASE_URL', 'https://model.example/v1');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the name reviewers used', () => {
  it.each([
    ['one reviewer is not enough', { topiramate: 1 }, '', 0],
    ['two reviewers are', { topiramate: 2 }, 'topiramate', 2],
  ])('%s', async (_, reviewers, term, named) => {
    expect(await deciding('topiramate', reviewers)).toMatchObject({ kind: 'tried_failed', term, named });
  });

  it('looks further when one reviewer used the whole term and more used a part of it', async () => {
    const reviewers = { 'topiramate and propranolol': 1, propranolol: 9, topiramate: 4 };
    expect(await deciding('topiramate and propranolol', reviewers)).toMatchObject({ term: 'propranolol', named: 9 });
  });

  it('never takes an adjective or the illness for the name of a treatment', async () => {
    const reviewers = { 'preventive migraine medication': 1, preventive: 13, migraine: 40, medication: 60 };
    expect(await deciding('preventive migraine medication', reviewers)).toMatchObject({ term: '', named: 0 });
  });

  it('counts each name once', async () => {
    const naming = vi.fn(async () => 1);
    await deciding('topiramate', naming);
    expect(naming).toHaveBeenCalledOnce();
  });

  it('keeps the document, without its full stop, when nobody named it', async () => {
    expect(await deciding('topiramate', {})).toMatchObject({ document: 'The pharmacy record', term: '' });
  });
});
