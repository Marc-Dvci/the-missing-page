/** The API. The model is a set of rules, and Meko a small working memory. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storedLesson } from '../src/agents/lessons.ts';
import { buildArchive } from '../src/core/archive.ts';
import { cardTitle, groupByTopic, summarise, type TopicSummary, writeCard } from '../src/core/card.ts';
import { packIndex, unpackIndex } from '../src/core/store.ts';
import type { Weights } from '../src/core/weigh.ts';
import type { Database } from '../src/db/open.ts';
import {
  ALLOWANCE,
  type Counter,
  createApp,
  type Limit,
  type Live,
  type Models,
  type Reading,
  spendAll,
} from '../src/server/app.ts';
import { seal, sealed } from '../src/server/seal.ts';
import { decision, ledgerOf, many } from './helpers.ts';
import { type MekoScript, MekoStandIn, modelAnswer } from './stand-in.ts';

const decisions = [
  ...many(30, () => decision('lost', { missing: ['tried_failed'] })),
  ...many(5, () => decision('won', { present: ['tried_failed'] })),
];
const archive = buildArchive(decisions);
const topic = [...archive.map.topics.values()].find((item) => item.parent)?.id ?? '';
const index = unpackIndex(packIndex(archive));
const archived = vi.fn(async () => archive);
const grouped = groupByTopic(archive, decisions);
const summary = (id: string): TopicSummary => summarise(archive, id, grouped.get(id) ?? []);
const LETTER = 'We have denied Repatha (evolocumab). LDL cholesterol was 128 mg/dL on the last test.';
const PHOTO = 'data:image/jpeg;base64,AAAA';
const LESSON = 'A pharmacy record proves it.';

/** Starts every count at `start`, except the names that match `only`. */
function counter(start = 0, only = /./): Counter {
  const totals = new Map<string, number>();
  const add = ({ name }: Limit): number => {
    totals.set(name, (totals.get(name) ?? (only.test(name) ? start : 0)) + 1);
    return totals.get(name) ?? 0;
  };
  return { spend: (limits) => spendAll(limits, add) };
}

const NOTHING_LEARNED: Weights = { kinds: [], topics: {}, shows: {}, words: {} };

const models = (change: Partial<Models> = {}): Models => ({
  read: async () => ({}),
  write: async () => ({ letter: [], refused: [] }),
  teach: async () => ({ drafts: [{ text: LESSON, leaks: [] }], text: LESSON, same: null }),
  config: { baseUrl: 'https://model.example/v1', apiKey: 'k', model: 'examiner' },
  ...change,
});

interface Setup {
  change?: Partial<Models> | null;
  counts?: Counter;
  memory?: MekoScript | null;
  database?: () => Promise<Database>;
}

function open({ change = {}, counts = counter(), memory = {}, database }: Setup = {}) {
  const meko = new MekoStandIn(memory ?? {});
  const app = createApp({
    index: async () => index,
    archive: archived,
    weights: async () => NOTHING_LEARNED,
    topic: async (id) => summary(id),
    counter: counts,
    today: () => '2027-01-10',
    ...(database ? { database } : {}),
    ...(change ? { models: models(change) } : {}),
    ...(memory ? { meko: { client: meko.client(), decisions: 'D', secret: 'secret' } } : {}),
  });
  const post = (path: string, body: unknown) =>
    app.request(path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
  const live = async (body: unknown): Promise<Live[]> =>
    (await (await post('/api/decide', body)).text())
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  return { app, meko, post, live };
}

const step = <S extends Live['step']>(lines: Live[], name: S): Extract<Live, { step: S }> =>
  (lines.find((line) => line.step === name) ?? expect.fail(`no step ${name}`)) as Extract<Live, { step: S }>;

/** What the Examiner answers in these tests. */
let ranked: unknown = [];
beforeEach(() => {
  ranked = [{ kind: 'tried_failed', document: 'the ezetimibe record', term: 'submitted', why: 'It is asked.' }];
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => modelAnswer(init, () => ({ ranked })));
});
afterEach(() => vi.unstubAllGlobals());

describe('POST /api/read', () => {
  const read = async (): Promise<Reading> => ({
    treatment: 'evolocumab [repatha]',
    condition: 'high cholesterol',
    proves: [
      { kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol was 128 mg/dL' },
      { kind: 'lab', detail: 'again', quote: '128 mg/dL on the last test' },
      { kind: 'tried_failed', detail: 'not on the page', quote: 'the patient tried three statins' },
      { kind: 'guideline', detail: 'x', quote: 'We have denied Repatha' },
      { kind: 'nonsense', detail: 'x', quote: 'We have denied Repatha' },
    ],
    asks: [
      { kind: 'severity', quote: 'denied Repatha (evolocumab)' },
      { kind: 'imaging', quote: 'send us the scan' },
    ],
  });

  it('names the treatment, and keeps only what is quoted from the text', async () => {
    const response = await open({ change: { read } }).post('/api/read', { text: LETTER });
    expect(await response.json()).toEqual({
      text: LETTER,
      treatment: 'evolocumab [repatha]',
      condition: 'high cholesterol',
      topic,
      proves: [{ kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol was 128 mg/dL' }],
      asks: [{ kind: 'severity', detail: '', quote: 'denied Repatha (evolocumab)' }],
    });
  });

  it('checks the quotes from a photo against the words read on it', async () => {
    const photo = async () => ({ ...(await read()), text: LETTER });
    const response = await open({ change: { read: photo } }).post('/api/read', { image: PHOTO });
    expect(await response.json()).toMatchObject({ text: LETTER, proves: [{ kind: 'lab' }] });
  });

  it('asks for a better photo when no words could be read', async () => {
    const blurred = async () => ({ text: '', proves: [] });
    expect((await open({ change: { read: blurred } }).post('/api/read', { image: PHOTO })).status).toBe(502);
  });

  it('leaves the treatment open when nobody appealed it', async () => {
    const unknown = async () => ({ treatment: 'moon dust' });
    const response = await open({ change: { read: unknown } }).post('/api/read', { text: LETTER });
    expect(await response.json()).toMatchObject({ topic: null, proves: [] });
  });

  it('keeps nothing of the page: only counts are stored, and Meko is not told', async () => {
    const stored: string[] = [];
    const { post, meko } = open({
      change: { read },
      counts: { spend: async (limits) => stored.push(...limits.map(({ name }) => name)) > 0 },
    });
    await post('/api/read', { text: LETTER });
    expect(stored).toEqual(['read:2027-01-10:local', 'read:2027-01-10', 'read']);
    expect(meko.calls).toEqual([]);
  });

  it.each([
    [400, { text: 'short' }],
    [400, 'not json'],
    [413, { text: 'x'.repeat(12_001) }],
    [413, { image: `${PHOTO}${'A'.repeat(2_000_000)}` }],
    [415, { image: 'data:text/html;base64,AAAA' }],
  ])('answers %i to a request it cannot use', async (status, body) => {
    expect((await open({ change: { read } }).post('/api/read', body)).status).toBe(status);
  });

  it.each([
    ['this visitor today', ALLOWANCE.read.visitor, /local$/],
    ['everyone today', ALLOWANCE.read.day, /^read:[\d-]+$/],
    ['everyone, ever', ALLOWANCE.read.ever, /^read$/],
  ])('stops at the allowance of %s', async (_who, start, only) => {
    const { post } = open({ change: { read }, counts: counter(start, only) });
    expect((await post('/api/read', { text: LETTER })).status).toBe(429);
  });

  it('stays useful without a model key, and when the model fails', async () => {
    expect((await open({ change: null }).post('/api/read', { text: LETTER })).status).toBe(503);
    const broken = async () => Promise.reject(new Error('down'));
    expect((await open({ change: { read: broken } }).post('/api/read', { text: LETTER })).status).toBe(502);
  });
});

describe('POST /api/decide, the live run', () => {
  const request = { topic, treatment: 'Repatha', condition: 'high cholesterol', facts: [], asks: [] };

  it('asks Meko, teaches it the missing card, decides, and records a turn', async () => {
    const { live, meko } = open();
    const lines = await live(request);
    expect(lines.map((line) => line.step)).toEqual(['librarian', 'found', 'examiner', 'decided', 'trace']);
    expect(step(lines, 'found')).toMatchObject({ from: 'meko', known: false, learned: { after: 'high' } });
    expect(step(lines, 'decided').decided).toMatchObject({
      kind: 'tried_failed',
      document: 'the ezetimibe record',
      term: 'submitted',
      named: 30,
    });
    expect(meko.calls.at(-1)?.name).toBe('conversation_add_message');
  });

  it('finds the card at once for the next visitor', async () => {
    const { live, meko } = open();
    meko.shelf('D').documents.set('card.md', writeCard(summary(topic)));
    const found = step(await live(request), 'found');
    expect(found).toMatchObject({ known: true, card: expect.stringContaining(cardTitle('Evolocumab (Repatha)')) });
  });

  it('puts what the plan’s letter asks for first', async () => {
    const { live } = open();
    const asks = [{ kind: 'severity', quote: 'please send a severity score' }];
    expect(step(await live({ ...request, asks }), 'decided').decided).toMatchObject({ kind: 'severity', asked: true });
  });

  it('hands over the lessons other patients left about this kind of document', async () => {
    const { live, meko } = open();
    const id = meko.promote('D', storedLesson('tried_failed', LESSON));
    meko.promote('D', storedLesson('imaging', 'Ask the radiology department.'));
    expect(step(await live(request), 'decided').lessons).toEqual([
      { id, kind: 'tried_failed', text: LESSON, confirmed: 0 },
    ]);
  });

  it('tells Meko the treatment and the condition, and nothing else of the file', async () => {
    const { live, meko } = open();
    ranked = [{ kind: 'tried_failed', document: 'the record of Ruth Alvarez', term: 'Alvarez' }];
    await live({ ...request, facts: [{ kind: 'lab', detail: 'LDL 128 of Ruth Alvarez', quote: 'x' }] });
    expect(meko.calls.length).toBeGreaterThan(4);
    expect(JSON.stringify(meko.calls)).not.toMatch(/Alvarez|128/);
  });

  it.each([
    ['Meko is not connected', { memory: null }],
    ['Meko refuses', { memory: { broken: ['context_search'] } }],
    ['the search allowance is spent', { counts: counter(ALLOWANCE.ask.ever, /^ask$/) }],
  ])('works from the archive’s own card when %s', async (_why, setup) => {
    const lines = await open(setup).live(request);
    expect(step(lines, 'found')).toMatchObject({ from: 'archive', card: writeCard(summary(topic)) });
    expect(step(lines, 'decided').decided.kind).toBe('tried_failed');
  });

  describe('with the archive in a database', () => {
    const opened = async (broken?: RegExp) => {
      const { query } = await ledgerOf(decisions, archive);
      const close = vi.fn(async () => undefined);
      const database = async () => ({
        close,
        query: async (text: string, values: unknown[]) => {
          if (broken?.test(text)) throw new Error('the connection dropped');
          return query(text, values);
        },
      });
      return { database, close };
    };
    const purposes = (lines: Live[]) => step(lines, 'decided').statements.map((item) => item.purpose);

    it('counts in SQL, shows the statements and stores them in the trace', async () => {
      const { database, close } = await opened();
      const { live, meko } = open({ database });
      const lines = await live(request);
      expect(step(lines, 'decided').decided).toMatchObject({ kind: 'tried_failed', term: 'submitted', named: 30 });
      expect(purposes(lines)).toEqual([
        'count what lost files lacked',
        'fit the count to this patient',
        'count the reviewers who named “submitted”',
      ]);
      const { sql } = JSON.parse(String(meko.calls.at(-1)?.args.metadata));
      expect(sql[0].text).toContain('FROM finding');
      expect(close).toHaveBeenCalledOnce();
    });

    it('never opens the archive file, which a small worker has no time for', async () => {
      const { database } = await opened();
      archived.mockClear();
      await open({ database }).live(request);
      expect(archived).not.toHaveBeenCalled();
    });

    it('gives the same answer as the archive file', async () => {
      const { database } = await opened();
      const facts = [{ kind: 'lab', detail: 'LDL 128', quote: 'x' }];
      const [withSql, without] = await Promise.all([
        open({ database }).live({ ...request, facts }),
        open().live({ ...request, facts }),
      ]);
      expect(step(withSql, 'decided').decided).toEqual(step(without, 'decided').decided);
      expect(purposes(without)).toEqual([]);
    });

    it('never tells Meko which pages the file has, or the name it looked for', async () => {
      const { database } = await opened();
      const { live, meko } = open({ database });
      ranked = [{ kind: 'tried_failed', document: 'the record of Ruth Alvarez', term: 'Alvarez' }];
      await live({ ...request, facts: [{ kind: 'lab', detail: 'LDL 128', quote: 'x' }] });
      const { sql } = JSON.parse(String(meko.calls.at(-1)?.args.metadata));
      expect(sql.map((item: { purpose: string }) => item.purpose)).toContain(
        'count the reviewers who named the document',
      );
      expect(JSON.stringify(sql)).not.toMatch(/Alvarez|values/);
    });

    it.each([
      ['it cannot be opened', async () => ({ database: async () => Promise.reject(new Error('no route')) }), []],
      ['the first count fails', () => opened(/FROM finding/), []],
      ['the second count fails', () => opened(/AS added/), ['count what lost files lacked']],
      [
        'a later count fails',
        () => opened(/AS times/),
        ['count what lost files lacked', 'fit the count to this patient'],
      ],
    ])('counts in the archive file when %s', async (_why, setup, ran) => {
      const lines = await open({ database: (await setup()).database }).live(request);
      expect(step(lines, 'decided').decided).toMatchObject({ kind: 'tried_failed', term: 'submitted', named: 30 });
      expect(purposes(lines)).toEqual(ran);
    });
  });

  it('saves how it was reached, and nothing of what the file shows or lacks', async () => {
    const { live, meko } = open();
    expect(step(await live(request), 'decided').decided.term).toBe('submitted');
    const { output, reasoning } = meko.calls.at(-1)?.args ?? {};
    expect(output).toBe('Named one document to add, from 35 decisions.');
    expect(`${output} ${reasoning}`).not.toMatch(/submitted|tried/i);
  });

  it.each([
    ['Meko refuses the turn', { memory: { broken: ['conversation_add_message'] } }],
    ['the turns are spent', { counts: counter(ALLOWANCE.trace.ever, /^trace$/) }],
  ])('keeps its answer when %s', async (_why, setup) => {
    const lines = await open(setup).live(request);
    expect(lines.map((line) => line.step)).toEqual(['librarian', 'found', 'examiner', 'decided']);
  });

  it('says so when the Examiner does not finish', async () => {
    vi.stubGlobal('fetch', async () => new Response('no', { status: 401 }));
    expect(step(await open().live(request), 'failed').error).toContain('The count on this page still works');
  });

  it.each([
    [503, { change: null }, request],
    [404, {}, { ...request, topic: 'moon-dust' }],
    [429, { counts: counter(ALLOWANCE.decide.ever, /^decide$/) }, request],
  ])('answers %i without asking anyone', async (status, setup, body) => {
    const { post, meko } = open(setup);
    expect((await post('/api/decide', body)).status).toBe(status);
    expect(meko.calls).toEqual([]);
  });
});

describe('POST /api/letter', () => {
  const request = {
    topic,
    kind: 'tried_failed',
    added: 'p2',
    pages: [{ text: LETTER }, { text: 'Ezetimibe failed.' }],
  };
  type Written = Parameters<Models['write']>;
  const writer = () => {
    const given: Written[] = [];
    const write = async (...args: Written) => {
      given.push(args);
      return { letter: [{ text: 'I appeal.', sources: ['p1'], words: [''], ok: true }], refused: [] };
    };
    return { given, change: { write } };
  };

  it('writes from the pages, one lost decision and one won', async () => {
    const { given, change } = writer();
    const response = await open({ change }).post('/api/letter', request);
    expect(await response.json()).toMatchObject({ letter: [{ text: 'I appeal.' }] });
    const [about, sources, added] = given[0];
    expect(about).toContain('Evolocumab (Repatha)');
    expect(added).toBe('p2');
    expect(sources.map((source) => source.id).slice(0, 2)).toEqual(['p1', 'p2']);
    expect(sources.slice(2).map((source) => /lost|won/.exec(source.text)?.[0])).toEqual(['lost', 'won']);
  });

  it('never calls a page found when it is not among the pages', async () => {
    const { given, change } = writer();
    await open({ change }).post('/api/letter', { ...request, added: 'p9' });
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
    expect((await open({ change: null }).post('/api/letter', request)).status).toBe(503);
    const spent = { ...writer(), counts: counter(ALLOWANCE.letter.ever, /^letter$/) };
    expect((await open(spent).post('/api/letter', request)).status).toBe(429);
    const broken = { write: async () => Promise.reject(new Error('down')) };
    expect((await open({ change: broken }).post('/api/letter', request)).status).toBe(502);
    const long = { ...request, pages: many(4, () => ({ text: 'x'.repeat(12_000) })) };
    expect((await open(writer()).post('/api/letter', long)).status).toBe(413);
  });
});

describe('the live memory', () => {
  it('lists what it holds: lessons, and the treatments nobody has asked about', async () => {
    const { app, meko } = open();
    meko.promote('D', storedLesson('tried_failed', LESSON));
    const before = await (await app.request('/api/memory')).json();
    expect(before).toMatchObject({ known: 0, unknown: [{ id: topic, decided: 35 }], lessons: [{ text: LESSON }] });
  });

  it('learns a treatment while the visitor watches, and holds it afterwards', async () => {
    const { app, post } = open();
    const learned = await (await post(`/api/memory/${topic}`, {})).json();
    expect(learned).toMatchObject({ known: false, learned: { after: 'high', outcome: 'improved' } });
    expect(await (await app.request('/api/memory')).json()).toMatchObject({ known: 1, unknown: [] });
    expect(await (await post(`/api/memory/${topic}`, {})).json()).toMatchObject({ known: true });
  });

  it('refuses an unknown treatment before asking Meko', async () => {
    const { post, meko } = open();
    expect((await post('/api/memory/moon-dust', {})).status).toBe(404);
    expect(meko.calls).toEqual([]);
  });

  it('answers plainly when it is off, spent or refused', async () => {
    const path = `/api/memory/${topic}`;
    expect((await open({ memory: null }).post(path, {})).status).toBe(503);
    const off = await open({ memory: null }).app.request('/api/memory');
    expect(await off.json()).toEqual({ lessons: [], known: 0, unknown: [] });
    expect((await open({ counts: counter(ALLOWANCE.ask.ever, /^ask$/) }).post(path, {})).status).toBe(429);
    expect((await open({ memory: { broken: ['context_search'] } }).post(path, {})).status).toBe(502);
    expect((await open({ memory: { broken: ['memory_get_all'] } }).app.request('/api/memory')).status).toBe(502);
  });

  it('teaches nothing once the learning allowance is spent', async () => {
    const { post, meko } = open({ counts: counter(ALLOWANCE.learn.ever, /^learn$/) });
    expect(await (await post(`/api/memory/${topic}`, {})).json()).toMatchObject({ known: false, card: '' });
    expect(meko.shelf('D').documents.size).toBe(0);
  });
});

describe('a visitor’s lesson', () => {
  const page = 'Ezetimibe filled four times and stopped after 16 weeks, target not reached.';
  const draft = { kind: 'tried_failed', title: 'Fill history', page };

  it('is drafted, sealed, and shared only when the visitor says so', async () => {
    const { post, meko } = open();
    const drafted = (await (await post('/api/lesson', draft)).json()) as Record<string, string>;
    expect(drafted.lesson).toBe(LESSON);
    expect(meko.shelf('D').memories).toEqual([]);
    const shared = await (await post('/api/lesson/share', { ...drafted, kind: 'tried_failed' })).json();
    expect(shared).toMatchObject({ shared: true, lessons: [{ text: LESSON, confirmed: 0 }] });
  });

  it('cannot be written by the visitor', async () => {
    const { post, meko } = open();
    const drafted = (await (await post('/api/lesson', draft)).json()) as Record<string, string>;
    for (const change of [{ lesson: 'Buy my cure.' }, { ticket: 'another' }, { same: 'memory-9' }])
      expect((await post('/api/lesson/share', { ...drafted, kind: 'tried_failed', ...change })).status).toBe(403);
    expect(meko.shelf('D').memories).toEqual([]);
  });

  describe('that somebody already left', () => {
    const setup = (counts = counter()) => {
      const { post, meko } = open({
        counts,
        change: { teach: async (_kind, _page, known) => ({ drafts: [], text: '', same: known[0] }) },
      });
      const id = meko.promote('D', storedLesson('tried_failed', LESSON));
      const agree = async () => {
        const drafted = (await (await post('/api/lesson', draft)).json()) as { same: { id: string } };
        return { ...drafted, kind: 'tried_failed', same: drafted.same.id };
      };
      const share = async (yes: unknown) => (await post('/api/lesson/share', yes)).json();
      return { post, meko, id, agree, share };
    };

    it('is confirmed instead of repeated, once per visitor', async () => {
      const { id, agree, share } = setup();
      expect(await share(await agree())).toMatchObject({ lessons: [{ id, confirmed: 1 }] });
      expect(await share(await agree())).toMatchObject({ lessons: [{ id, confirmed: 2 }] });
    });

    it('counts one yes once, one after the other or all at the same time', async () => {
      const { meko, agree, share } = setup();
      const yes = await agree();
      await share(yes);
      await share(yes);
      expect(meko.shelf('D').memories).toHaveLength(2);
      const other = await agree();
      await Promise.all([share(other), share(other), share(other)]);
      expect(await share(other)).toMatchObject({ lessons: [{ confirmed: 2 }] });
    });

    it('stops at the allowance for sharing', async () => {
      const { post, agree, meko } = setup(counter(ALLOWANCE.share.ever, /^share$/));
      expect((await post('/api/lesson/share', await agree())).status).toBe(429);
      expect(meko.shelf('D').memories).toHaveLength(1);
    });
  });

  it('answers plainly when there is nothing to teach from, or nothing passed', async () => {
    expect((await open().post('/api/lesson', { ...draft, page: 'short' })).status).toBe(400);
    expect((await open({ memory: null }).post('/api/lesson', draft)).status).toBe(503);
    expect((await open({ counts: counter(ALLOWANCE.lesson.ever, /^lesson$/) }).post('/api/lesson', draft)).status).toBe(
      429,
    );
    const teach = async () => ({
      drafts: [{ text: 'Ask Ann.', leaks: [{ what: 'name' as const, text: 'Ann' }] }],
      text: '',
      same: null,
    });
    const answer = await (await open({ change: { teach } }).post('/api/lesson', draft)).json();
    expect(answer).toMatchObject({ lesson: '', seal: '', refused: [{ text: 'Ask Ann.' }] });
    const broken = { teach: async () => Promise.reject(new Error('down')) };
    expect((await open({ change: broken }).post('/api/lesson', draft)).status).toBe(502);
  });
});

describe('the allowance', () => {
  it('stops at the first count that is full, and leaves the wider ones alone', async () => {
    const used = new Map([['visitor', 2]]);
    const add = ({ name }: Limit) => {
      used.set(name, (used.get(name) ?? 0) + 1);
      return used.get(name) ?? 0;
    };
    const limits = ['visitor', 'day', 'ever'].map((name) => ({ name, most: 3 }));
    expect(await spendAll(limits, add)).toBe(true);
    expect(await spendAll(limits, add)).toBe(false);
    expect([...used.values()]).toEqual([4, 1, 1]);
  });

  it('lets several people behind one address try everything, and never more than a day holds', () => {
    for (const { visitor, day, ever } of Object.values(ALLOWANCE)) {
      expect(visitor).toBeGreaterThanOrEqual(8);
      expect(visitor).toBeLessThanOrEqual(day);
      expect(day).toBeLessThanOrEqual(ever);
    }
  });
});

describe('the seal', () => {
  it('holds for the same text and the same secret only', async () => {
    const mark = await seal('secret', ['a', 'b']);
    expect(await sealed('secret', ['a', 'b'], mark)).toBe(true);
    expect(await sealed('secret', ['ab', ''], mark)).toBe(false);
    expect(await sealed('other', ['a', 'b'], mark)).toBe(false);
    expect(await sealed('secret', ['a', 'b'], 'not a mark')).toBe(false);
  });
});

describe('the rest', () => {
  it('reports what is switched on', async () => {
    const off = open({ change: null, memory: null });
    expect(await (await off.app.request('/api/health')).json()).toEqual({
      ok: true,
      models: false,
      memory: false,
      database: false,
    });
  });

  it('answers unknown paths with 404', async () => {
    expect((await open().app.request('/api/else')).status).toBe(404);
  });
});
