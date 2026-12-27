import { describe, expect, it } from 'vitest';
import { buildArchive } from '../src/core/archive.ts';
import { Budget, Meko } from '../src/meko/client.ts';
import { ALLOWANCE, type Counter, createApp, type Reading } from '../src/server/app.ts';
import { decision, many } from './helpers.ts';

const archive = buildArchive(many(30, () => decision('lost', { missing: ['tried_failed'] })));
const topic = [...archive.map.topics.values()].find((item) => item.parent)?.id ?? '';
const LETTER = 'We have denied Repatha (evolocumab). LDL cholesterol was 128 mg/dL on the last test.';

function counter(start = 0): Counter & { names: string[] } {
  const totals = new Map<string, number>();
  const names: string[] = [];
  return {
    names,
    add: async (name) => {
      names.push(name);
      totals.set(name, (totals.get(name) ?? start) + 1);
      return totals.get(name) ?? 0;
    },
  };
}

function open({
  read,
  start = 0,
  answers,
}: {
  read?: (text: string) => Promise<Reading>;
  start?: number;
  answers?: unknown[];
} = {}) {
  const queue = [...(answers ?? [])];
  const client = new Meko({
    apiKey: 'k',
    budget: new Budget({ turns: 9, memoryAdds: 9, contextSearches: 9, memorySearches: 9, knowledgeSearches: 9 }),
    wait: async () => {},
    fetch: (async () =>
      new Response(
        JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify(queue.shift()) }] } }),
      )) as typeof fetch,
  });
  return createApp({
    archive: async () => archive,
    counter: counter(start),
    today: () => '2027-01-10',
    ...(read ? { read } : {}),
    ...(answers ? { meko: { client, decisions: 'd-1' } } : {}),
  });
}

const post = (app: ReturnType<typeof open>, body: unknown) =>
  app.request('/api/read', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });

describe('POST /api/read', () => {
  const read = async (): Promise<Reading> => ({
    treatment: 'evolocumab [repatha]',
    proves: [
      { kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol was 128 mg/dL' },
      { kind: 'tried_failed', detail: 'invented', quote: 'the patient tried three statins' },
      { kind: 'guideline', detail: 'x', quote: 'We have denied Repatha' },
      { kind: 'nonsense', detail: 'x', quote: 'We have denied Repatha' },
    ],
  });

  it('names the treatment and keeps only evidence quoted from the text', async () => {
    const response = await post(open({ read }), { text: LETTER });
    expect(await response.json()).toEqual({
      treatment: 'evolocumab [repatha]',
      topic,
      proves: [{ kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol was 128 mg/dL' }],
    });
  });

  it('says so when the treatment is unknown', async () => {
    const response = await post(open({ read: async () => ({ treatment: 'moon dust' }) }), { text: LETTER });
    expect(await response.json()).toMatchObject({ topic: null, proves: [] });
  });

  it.each([
    [400, { text: 'short' }],
    [400, 'not json'],
    [413, { text: 'x'.repeat(12_001) }],
  ])('answers %i to a request it cannot use', async (status, body) => {
    expect((await post(open({ read }), body)).status).toBe(status);
  });

  it('stops when the day’s allowance is spent', async () => {
    expect((await post(open({ read, start: ALLOWANCE.readsPerDay }), { text: LETTER })).status).toBe(429);
  });

  it('stays useful without a model key, and when the model fails', async () => {
    expect((await post(open(), { text: LETTER })).status).toBe(503);
    const broken = async () => Promise.reject(new Error('down'));
    expect((await post(open({ read: broken }), { text: LETTER })).status).toBe(502);
  });
});

describe('GET /api/memory/:topic', () => {
  const found = {
    match_quality: 'high',
    agent_hint: 'use it',
    results: { knowledge_base: [{ chunk_text: 'Repatha denied: …', rerank_score: 0.99 }] },
  };

  it('returns Meko’s passages with its own grade', async () => {
    const response = await open({ answers: [{ id: 'c-1' }, found] }).request(`/api/memory/${topic}`);
    expect(await response.json()).toMatchObject({ quality: 'high', hint: 'use it', passages: ['Repatha denied: …'] });
  });

  it('refuses unknown treatments before asking Meko', async () => {
    expect((await open({ answers: [] }).request('/api/memory/moon-dust')).status).toBe(404);
  });

  it('answers plainly when Meko refuses', async () => {
    const response = await open({ answers: [{ error: 'free_tier_limit_reached' }] }).request(`/api/memory/${topic}`);
    expect(response.status).toBe(502);
  });

  it('never passes the lifetime allowance', async () => {
    const response = await open({ answers: [], start: ALLOWANCE.asksForEver }).request(`/api/memory/${topic}`);
    expect(response.status).toBe(429);
  });

  it('says when no memory is connected', async () => {
    expect((await open().request(`/api/memory/${topic}`)).status).toBe(503);
  });
});

describe('the rest', () => {
  it('reports what is switched on', async () => {
    expect(await (await open().request('/api/health')).json()).toEqual({ ok: true, reads: false, memory: false });
  });

  it('answers unknown paths with 404', async () => {
    expect((await open().request('/api/else')).status).toBe(404);
  });
});
