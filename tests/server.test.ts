import { describe, expect, it } from 'vitest';
import { buildArchive } from '../src/core/archive.ts';
import { cardQuestion, groupByTopic, summarise, type TopicSummary } from '../src/core/card.ts';
import { Budget, Meko } from '../src/meko/client.ts';
import { ALLOWANCE, type Counter, createApp, type Reading, type ServerOptions } from '../src/server/app.ts';
import { decision, many } from './helpers.ts';

const decisions = [
  ...many(30, () => decision('lost', { missing: ['tried_failed'] })),
  ...many(5, () => decision('won', { present: ['tried_failed'] })),
];
const archive = buildArchive(decisions);
const topic = [...archive.map.topics.values()].find((item) => item.parent)?.id ?? '';
const grouped = groupByTopic(archive, decisions);
const summary = (id: string): TopicSummary => summarise(archive, id, grouped.get(id) ?? []);
const LETTER = 'We have denied Repatha (evolocumab). LDL cholesterol was 128 mg/dL on the last test.';
const PHOTO = 'data:image/jpeg;base64,AAAA';

/** Starts every count at `start`, except the names that match `only`. */
function counter(start = 0, only = /./): Counter {
  const totals = new Map<string, number>();
  return {
    add: async (name) => {
      totals.set(name, (totals.get(name) ?? (only.test(name) ? start : 0)) + 1);
      return totals.get(name) ?? 0;
    },
  };
}

interface Setup extends Partial<Pick<ServerOptions, 'read' | 'write' | 'counter'>> {
  /** What Meko's tools answer, by name. */
  tools?: Record<string, unknown>;
}

function open({ tools, counter: counts = counter(), ...models }: Setup = {}) {
  const asked: { name: string; args: Record<string, unknown> }[] = [];
  const fetch = async (url: string, init?: RequestInit) => {
    if (url.includes('upload-url'))
      return Response.json({ data: { url: 'https://store.example', key: 'k', already_uploaded: true } });
    if (url.includes('document-status')) return Response.json({ data: { state: 'completed' } });
    const { params } = JSON.parse(String(init?.body));
    asked.push({ name: params.name, args: params.arguments });
    const text = JSON.stringify(params.name === 'conversation_create' ? { id: 'c-1' } : tools?.[params.name]);
    return Response.json({ result: { content: [{ type: 'text', text }] } });
  };
  const client = new Meko({
    apiKey: 'k',
    budget: new Budget({ turns: 0, memoryAdds: 0, contextSearches: 9, memorySearches: 0, knowledgeSearches: 0 }),
    wait: async () => {},
    fetch: fetch as typeof globalThis.fetch,
  });
  const app = createApp({
    archive: async () => archive,
    topic: async (id) => summary(id),
    counter: counts,
    today: () => '2027-01-10',
    ...models,
    ...(tools ? { meko: { client, decisions: 'd-1' } } : {}),
  });
  const post = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { app, asked, post };
}

describe('POST /api/read', () => {
  const read = async (): Promise<Reading> => ({
    treatment: 'evolocumab [repatha]',
    condition: 'high cholesterol',
    proves: [
      { kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol was 128 mg/dL' },
      { kind: 'lab', detail: 'again', quote: '128 mg/dL on the last test' },
      { kind: 'tried_failed', detail: 'invented', quote: 'the patient tried three statins' },
      { kind: 'guideline', detail: 'x', quote: 'We have denied Repatha' },
      { kind: 'nonsense', detail: 'x', quote: 'We have denied Repatha' },
    ],
  });

  it('names the treatment and keeps only evidence quoted from the text', async () => {
    const response = await open({ read }).post('/api/read', { text: LETTER });
    expect(await response.json()).toEqual({
      text: LETTER,
      treatment: 'evolocumab [repatha]',
      condition: 'high cholesterol',
      topic,
      proves: [{ kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol was 128 mg/dL' }],
    });
  });

  it('checks the quotes from a photo against the words read on it', async () => {
    const photo = async () => ({ ...(await read()), text: LETTER });
    const response = await open({ read: photo }).post('/api/read', { image: PHOTO });
    expect(await response.json()).toMatchObject({ text: LETTER, proves: [{ kind: 'lab' }] });
  });

  it('asks for a better photo when no words could be read', async () => {
    const blurred = async () => ({ text: '', proves: [] });
    expect((await open({ read: blurred }).post('/api/read', { image: PHOTO })).status).toBe(502);
  });

  it('leaves the treatment open when nobody appealed it', async () => {
    const response = await open({ read: async () => ({ treatment: 'moon dust' }) }).post('/api/read', { text: LETTER });
    expect(await response.json()).toMatchObject({ topic: null, proves: [] });
  });

  it('keeps nothing of the page: only counts are stored, and Meko is not told', async () => {
    const stored: string[] = [];
    const counts: Counter = { add: async (name) => stored.push(name) && 1 };
    const { post, asked } = open({ read, counter: counts, tools: {} });
    await post('/api/read', { text: LETTER });
    expect(stored).toEqual(['read:2027-01-10:local', 'read:2027-01-10', 'read']);
    expect(asked).toEqual([]);
  });

  it.each([
    [400, { text: 'short' }],
    [400, 'not json'],
    [413, { text: 'x'.repeat(12_001) }],
    [413, { image: `${PHOTO}${'A'.repeat(2_000_000)}` }],
    [415, { image: 'data:text/html;base64,AAAA' }],
  ])('answers %i to a request it cannot use', async (status, body) => {
    expect((await open({ read }).post('/api/read', body)).status).toBe(status);
  });

  it.each([
    ['this visitor today', ALLOWANCE.read.visitor, /local$/],
    ['everyone today', ALLOWANCE.read.day, /^read:[\d-]+$/],
    ['everyone, ever', ALLOWANCE.read.ever, /^read$/],
  ])('stops at the allowance of %s', async (_who, start, only) => {
    const { post } = open({ read, counter: counter(start, only) });
    expect((await post('/api/read', { text: LETTER })).status).toBe(429);
  });

  it('stays useful without a model key, and when the model fails', async () => {
    expect((await open().post('/api/read', { text: LETTER })).status).toBe(503);
    const broken = async () => Promise.reject(new Error('down'));
    expect((await open({ read: broken }).post('/api/read', { text: LETTER })).status).toBe(502);
  });
});

describe('POST /api/letter', () => {
  const request = {
    topic,
    kind: 'tried_failed',
    added: 'p2',
    pages: [{ text: LETTER }, { text: 'Ezetimibe failed.' }],
  };
  type Written = Parameters<NonNullable<ServerOptions['write']>>;
  const writer = () => {
    const given: Written[] = [];
    const write = async (...args: Written) => {
      given.push(args);
      return { letter: [{ text: 'I appeal.', sources: ['p1'], ok: true }], refused: [] };
    };
    return { given, write };
  };

  it('writes from the pages, one lost decision and one won', async () => {
    const { given, write } = writer();
    const response = await open({ write }).post('/api/letter', request);
    expect(await response.json()).toMatchObject({ letter: [{ text: 'I appeal.' }] });
    const [about, sources, added] = given[0];
    expect(about).toContain('Evolocumab (Repatha)');
    expect(added).toBe('p2');
    expect(sources.map((source) => source.id).slice(0, 2)).toEqual(['p1', 'p2']);
    expect(sources.slice(2).map((source) => /lost|won/.exec(source.text)?.[0])).toEqual(['lost', 'won']);
  });

  it('never calls a page found when it is not among the pages', async () => {
    const { given, write } = writer();
    await open({ write }).post('/api/letter', { ...request, added: 'p9' });
    expect(given[0][2]).toBeUndefined();
  });

  it.each([
    ['no pages', { ...request, pages: [] }],
    ['an unknown treatment', { ...request, topic: 'moon-dust' }],
    ['an unknown kind', { ...request, kind: 'magic' }],
    ['no body', 'x'],
  ])('refuses %s', async (_what, body) => {
    expect((await open(writer()).post('/api/letter', body)).status).toBe(400);
  });

  it('answers plainly when it is off, spent or broken', async () => {
    expect((await open().post('/api/letter', request)).status).toBe(503);
    const spent = { ...writer(), counter: counter(ALLOWANCE.letter.ever, /^letter$/) };
    expect((await open(spent).post('/api/letter', request)).status).toBe(429);
    const broken = { write: async () => Promise.reject(new Error('down')) };
    expect((await open(broken).post('/api/letter', request)).status).toBe(502);
    const long = { ...request, pages: many(4, () => ({ text: 'x'.repeat(12_000) })) };
    expect((await open(writer()).post('/api/letter', long)).status).toBe(413);
  });
});

describe('the live memory', () => {
  const question = cardQuestion('Evolocumab (Repatha)');
  const found = (text: string, match_quality = 'high') => ({
    match_quality,
    results: { knowledge_base: [{ chunk_text: text, rerank_score: 0.99 }] },
  });

  it('returns Meko’s passage with its own grade', async () => {
    const { app } = open({ tools: { context_search: found(`# ${question}`) } });
    const response = await app.request(`/api/memory/${topic}`);
    expect(await response.json()).toMatchObject({
      quality: 'high',
      known: true,
      passages: [{ text: `# ${question}` }],
    });
  });

  it('does not count another treatment’s card as an answer', async () => {
    const { app } = open({ tools: { context_search: found('# Otezla denied') } });
    expect(await (await app.request(`/api/memory/${topic}`)).json()).toMatchObject({ quality: 'high', known: false });
  });

  it('learns a treatment it did not know, and replays the search', async () => {
    const { post, asked } = open({
      tools: {
        selflearning_query_log: { rows: [{ id: 'log-1', query: question, searched_at: new Date().toISOString() }] },
        selflearning_verify: {
          outcome: 'improved',
          before: { best_score: null },
          after: { band: 'high', best_score: 0.9 },
        },
      },
    });
    const response = await post(`/api/memory/${topic}/learn`, {});
    expect(await response.json()).toMatchObject({ after: 'high', outcome: 'improved', scores: [0, 0.9] });
    expect(asked.every((call) => call.name === 'conversation_create' || call.args.datapack_id === 'd-1')).toBe(true);
  });

  it.each([
    ['/api/memory/moon-dust', 'GET'],
    ['/api/memory/moon-dust/learn', 'POST'],
  ])('refuses an unknown treatment before asking Meko: %s', async (path, method) => {
    const { app, asked } = open({ tools: {} });
    expect((await app.request(path, { method })).status).toBe(404);
    expect(asked).toEqual([]);
  });

  it('answers plainly when Meko refuses', async () => {
    const { app, post } = open({
      tools: { context_search: { error: 'limit_reached' }, selflearning_query_log: { error: 'limit_reached' } },
    });
    expect((await app.request(`/api/memory/${topic}`)).status).toBe(502);
    expect((await post(`/api/memory/${topic}/learn`, {})).status).toBe(502);
  });

  it('never passes the lifetime allowance', async () => {
    const asks = open({ tools: {}, counter: counter(ALLOWANCE.ask.ever, /^ask$/) });
    expect((await asks.app.request(`/api/memory/${topic}`)).status).toBe(429);
    const lessons = open({ tools: {}, counter: counter(ALLOWANCE.learn.ever, /^learn$/) });
    expect((await lessons.post(`/api/memory/${topic}/learn`, {})).status).toBe(429);
  });

  it('says when no memory is connected', async () => {
    const { app, post } = open();
    expect((await app.request(`/api/memory/${topic}`)).status).toBe(503);
    expect((await post(`/api/memory/${topic}/learn`, {})).status).toBe(503);
  });
});

describe('the rest', () => {
  it('reports what is switched on', async () => {
    const response = await open().app.request('/api/health');
    expect(await response.json()).toEqual({ ok: true, reads: false, writes: false, memory: false });
  });

  it('answers unknown paths with 404', async () => {
    expect((await open().app.request('/api/else')).status).toBe(404);
  });
});
