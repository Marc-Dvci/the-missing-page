/** The API behind the page. The rest of the site is static files and works without it. */
import { type Context, Hono } from 'hono';
import { isKnown, type Learned, learn } from '../agents/learn.ts';
import { decisionSource } from '../agents/letter.ts';
import { AgentTools } from '../agents/recorder.ts';
import type { Call } from '../agents/run-log.ts';
import type { Archive } from '../core/archive.ts';
import { cardQuestion, closest, type TopicSummary } from '../core/card.ts';
import { type EvidenceKind, isEvidenceKind, MEDICINE_KINDS } from '../core/evidence.ts';
import type { CheckedSentence, Source } from '../core/letter.ts';
import { quoteIsIn } from '../core/text.ts';
import { findTopic } from '../core/topics.ts';
import { Access, BudgetSpent, type Meko } from '../meko/client.ts';

/** Counts that survive between requests: one number per name. */
export interface Counter {
  /** Adds one and returns the new total. */
  add(name: string, seconds?: number): Promise<number>;
}

export interface Reading {
  /** The words on a photographed page. */
  text?: string;
  treatment?: string;
  condition?: string;
  proves?: { kind?: unknown; detail?: unknown; quote?: unknown }[];
}

export interface ServerOptions {
  archive: () => Promise<Archive>;
  topic: (id: string) => Promise<TopicSummary>;
  counter: Counter;
  /** Reads a page with the language model. Absent when no key is set. */
  read?: (page: { text: string } | { image: string }) => Promise<Reading>;
  write?: (
    about: string,
    sources: Source[],
    added?: string,
  ) => Promise<{ letter: CheckedSentence[]; refused: CheckedSentence[] }>;
  meko?: { client: Meko; decisions: string };
  today?: () => string;
}

/** What a public page may spend: per visitor and day, per day, and in all. */
export const ALLOWANCE = {
  read: { visitor: 24, day: 400, ever: 6000 },
  letter: { visitor: 3, day: 40, ever: 300 },
  ask: { visitor: 6, day: 60, ever: 300 },
  learn: { visitor: 3, day: 25, ever: 120 },
} as const;

type Spending = keyof typeof ALLOWANCE;

const MAX_TEXT = 12_000;
const MAX_IMAGE = 2_000_000;
const MAX_PAGES = 12;
const DAY = 86_400;
const RECENTLY = 15 * 60_000;

const SPENT: Record<Spending, string> = {
  read: 'That is enough pages for today. Choose the treatment from the list and tick what your file shows.',
  letter: 'That is enough letters for today.',
  ask: 'The live memory has answered enough for today. The evidence on this page is the same.',
  learn: 'The memory has learned enough for today.',
};

const NO_READER = 'Reading pages is off here. Choose the treatment from the list and tick what your file shows.';
const NO_MEMORY = 'The live memory is not connected here.';

export function createApp(options: ServerOptions): Hono {
  const { archive, topic, counter, read, write, meko } = options;
  const today = options.today ?? (() => new Date().toISOString().slice(0, 10));
  const app = new Hono();

  /** Counts one use. Every limit has to hold: this visitor today, everyone today, everyone ever. */
  const allowed = async (c: Context, what: Spending): Promise<boolean> => {
    const limit = ALLOWANCE[what];
    const day = today();
    const visitor = c.req.header('cf-connecting-ip') ?? 'local';
    return (
      (await counter.add(`${what}:${day}:${visitor}`, DAY)) <= limit.visitor &&
      (await counter.add(`${what}:${day}`, DAY)) <= limit.day &&
      (await counter.add(what)) <= limit.ever
    );
  };

  app.get('/api/health', (c) =>
    c.json({ ok: true, reads: Boolean(read), writes: Boolean(write), memory: Boolean(meko) }),
  );

  /** Reads one page: which treatment it is about, and which evidence it documents, each with its quote. */
  app.post('/api/read', async (c) => {
    if (!read) return c.json({ error: NO_READER }, 503);
    const body = await c.req.json<{ text?: unknown; image?: unknown }>().catch(() => null);
    const image = typeof body?.image === 'string' ? body.image : null;
    const typed = typeof body?.text === 'string' ? body.text.trim() : '';
    if (image) {
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(image)) return c.json({ error: 'Add a photo, or a PDF.' }, 415);
      if (image.length > MAX_IMAGE) return c.json({ error: 'That photo is too large.' }, 413);
    } else {
      if (typed.length < 40) return c.json({ error: 'Paste the letter, or a few lines of it.' }, 400);
      if (typed.length > MAX_TEXT) return c.json({ error: `Paste at most ${MAX_TEXT} characters at a time.` }, 413);
    }
    if (!(await allowed(c, 'read'))) return c.json({ error: SPENT.read }, 429);
    const answer = await read(image ? { image } : { text: typed }).catch(() => null);
    const text = image ? String(answer?.text ?? '').trim() : typed;
    if (!answer || text.length < 20) {
      return c.json({ error: 'This page could not be read. Try a sharper photo, or paste the text.' }, 502);
    }
    const { map } = await archive();
    const proves = (answer.proves ?? []).flatMap(({ kind, detail, quote }) =>
      isEvidenceKind(kind) && !MEDICINE_KINDS.includes(kind) && typeof quote === 'string' && quoteIsIn(quote, text)
        ? [{ kind: kind as EvidenceKind, detail: String(detail ?? ''), quote }]
        : [],
    );
    return c.json({
      text,
      treatment: answer.treatment ?? '',
      condition: answer.condition ?? '',
      topic: answer.treatment ? findTopic(map, answer.treatment) : null,
      proves: proves.filter((item, index) => proves.findIndex((other) => other.kind === item.kind) === index),
    });
  });

  /** Drafts the appeal from the visitor's own pages and two real decisions. Nothing is kept. */
  app.post('/api/letter', async (c) => {
    if (!write) return c.json({ error: 'Writing letters is off here.' }, 503);
    const body = await c.req
      .json<{ topic?: unknown; kind?: unknown; condition?: unknown; added?: unknown; pages?: unknown }>()
      .catch(() => null);
    const pages = (Array.isArray(body?.pages) ? body.pages : [])
      .map((page: unknown) => String((page as { text?: unknown } | null)?.text ?? '').trim())
      .filter((text) => text !== '')
      .slice(0, MAX_PAGES);
    const { map } = await archive();
    if (
      typeof body?.topic !== 'string' ||
      !map.topics.has(body.topic) ||
      !isEvidenceKind(body.kind) ||
      pages.length === 0
    )
      return c.json({ error: 'Add the denial letter and at least one page of the file first.' }, 400);
    if (pages.join('').length > 3 * MAX_TEXT) return c.json({ error: 'That is too much text for one letter.' }, 413);
    if (!(await allowed(c, 'letter'))) return c.json({ error: SPENT.letter }, 429);
    const summary = await topic(body.topic);
    const condition = typeof body.condition === 'string' ? body.condition : '';
    const facts = summary.kinds.find((item) => item.kind === body.kind);
    const decisions = [
      ...closest(facts?.gaps ?? [], condition)
        .slice(0, 1)
        .map((item) => ({ ...item, won: false })),
      ...closest(facts?.wins ?? [], condition)
        .slice(0, 1)
        .map((item) => ({ ...item, won: true })),
    ].map(decisionSource);
    const sources = [...pages.map((text, index) => ({ id: `p${index + 1}`, text })), ...decisions];
    const added = sources.some((source) => source.id === body.added) ? String(body.added) : undefined;
    const written = await write(`Treatment: ${summary.name}.`, sources, added).catch(() => null);
    if (!written) return c.json({ error: 'The letter could not be written. Try again in a minute.' }, 502);
    return c.json(written);
  });

  const librarian = async (calls: Call[]): Promise<AgentTools> => {
    const { client, decisions } = meko as NonNullable<typeof meko>;
    const packs = { decisions, patient: '', 'next-patient': '', clinic: '' };
    const access = new Access('librarian', ['decisions'], client, packs);
    const conversation = await access.tool('decisions', 'conversation_create', { title: 'A visitor’s question' });
    return new AgentTools(access, String(conversation.id), calls);
  };

  /** Asks the shared memory in Meko, live, what it knows about one treatment. */
  app.get('/api/memory/:topic', async (c) => {
    if (!meko) return c.json({ error: NO_MEMORY }, 503);
    const found = (await archive()).map.topics.get(c.req.param('topic'));
    if (!found) return c.json({ error: 'Unknown treatment.' }, 404);
    if (!(await allowed(c, 'ask'))) return c.json({ error: SPENT.ask }, 429);
    const calls: Call[] = [];
    try {
      const answer = await (await librarian(calls)).search('decisions', cardQuestion(found.name), 3, 'knowledge_base');
      return c.json({
        quality: answer.quality,
        known: isKnown(answer, found),
        ms: calls[0].ms,
        query: cardQuestion(found.name),
        passages: answer.hits.filter((hit) => hit.source === 'knowledge').slice(0, 2),
      });
    } catch (error) {
      return c.json({ error: unanswered(error) }, 502);
    }
  });

  /** The memory had a gap: writes the missing card from the archive and replays the same search. */
  app.post('/api/memory/:topic/learn', async (c) => {
    if (!meko) return c.json({ error: NO_MEMORY }, 503);
    const id = c.req.param('topic');
    const found = (await archive()).map.topics.get(id);
    if (!found) return c.json({ error: 'Unknown treatment.' }, 404);
    if (!(await allowed(c, 'learn'))) return c.json({ error: SPENT.learn }, 429);
    const calls: Call[] = [];
    const started = Date.now();
    try {
      const tools = await librarian(calls);
      const learned: Learned = await learn(tools, cardQuestion(found.name), await topic(id), started - RECENTLY);
      return c.json({ ...learned, ms: Date.now() - started });
    } catch (error) {
      return c.json({ error: unanswered(error) }, 502);
    }
  });

  app.notFound((c) => c.json({ error: 'Not found' }, 404));
  return app;
}

const unanswered = (error: unknown): string =>
  error instanceof BudgetSpent
    ? SPENT.ask
    : 'The live memory did not answer. The evidence on this page comes from the same decisions.';
