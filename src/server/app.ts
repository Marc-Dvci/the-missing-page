/** The API behind the page. The rest of the site is static files and works without it. */
import { type Context, Hono } from 'hono';
import { stream } from 'hono/streaming';
import { type Decided, decide } from '../agents/decide.ts';
import { type Claim, proven, requested } from '../agents/facts.ts';
import { type Recall, recall } from '../agents/learn.ts';
import {
  type LessonDraft,
  readLessons,
  type SharedLesson,
  storedConfirmation,
  storedLesson,
} from '../agents/lessons.ts';
import { decisionSource } from '../agents/letter.ts';
import { AgentTools } from '../agents/recorder.ts';
import type { Call } from '../agents/run-log.ts';
import type { Archive } from '../core/archive.ts';
import { cardName, closest, memoryQuestion, type TopicSummary, writeCard } from '../core/card.ts';
import { type EvidenceKind, isEvidenceKind } from '../core/evidence.ts';
import type { CheckedSentence, Source } from '../core/letter.ts';
import { findTopic, type TopicIndex } from '../core/topics.ts';
import type { Weights } from '../core/weigh.ts';
import type { Database } from '../db/open.ts';
import type { ModelConfig } from '../llm/client.ts';
import { Access, type Meko, type Meter } from '../meko/client.ts';
import { type Asked, countingFor, forTrace } from './counting.ts';
import { seal, sealed } from './seal.ts';

/** One count and what it may reach. It starts again after `seconds`, or never. */
export interface Limit {
  name: string;
  most: number;
  seconds?: number;
}

/** Counts that survive between requests: one number per name. */
export interface Counter {
  /** Adds one to each count, in order, and stops with `false` at the first that goes over. */
  spend(limits: Limit[]): Promise<boolean>;
}

/** The rule every counter follows, wherever it keeps its numbers. */
export async function spendAll(
  limits: readonly Limit[],
  add: (limit: Limit) => number | Promise<number>,
): Promise<boolean> {
  for (const limit of limits) if ((await add(limit)) > limit.most) return false;
  return true;
}

export interface Reading {
  /** The words on a photographed page. */
  text?: string;
  treatment?: string;
  condition?: string;
  proves?: Claim[];
  /** What a denial letter itself names as missing. */
  asks?: Claim[];
}

export interface Models {
  /** Reads a page. */
  read: (page: { text: string } | { image: string }) => Promise<Reading>;
  write: (
    about: string,
    sources: Source[],
    added?: string,
  ) => Promise<{ letter: CheckedSentence[]; refused: CheckedSentence[] }>;
  /** Writes what the next patient can learn from a page, and looks at it twice. */
  teach: (kind: EvidenceKind, page: { title: string; text: string }, known: SharedLesson[]) => Promise<LessonDraft>;
  /** The Examiner's model. */
  config: ModelConfig;
}

export interface ServerOptions {
  /** The names of every treatment. */
  index: () => Promise<TopicIndex>;
  /** Every count, for a server without a database. */
  archive: () => Promise<Archive>;
  topic: (id: string) => Promise<TopicSummary>;
  counter: Counter;
  /** Absent when no key is set. */
  models?: Models;
  meko?: { client: Meko; decisions: string; secret: string };
  /** What was learned from the archive, for a server without a database. */
  weights: () => Promise<Weights>;
  /** The archive in YugabyteDB, opened for one live run. Without it the counts come from the archive file. */
  database?: () => Promise<Database>;
  today?: () => string;
}

/** What a public page may spend: per visitor and day, per day, and in all. */
export const ALLOWANCE = {
  read: { visitor: 160, day: 400, ever: 3000 },
  decide: { visitor: 80, day: 200, ever: 1000 },
  letter: { visitor: 20, day: 40, ever: 300 },
  ask: { visitor: 40, day: 80, ever: 300 },
  learn: { visitor: 8, day: 15, ever: 40 },
  lesson: { visitor: 10, day: 20, ever: 80 },
  share: { visitor: 12, day: 30, ever: 120 },
  /** Turns saved in Meko. The plan gives a thousand for life, and an answer is worth more than its record. */
  trace: { visitor: 80, day: 200, ever: 700 },
} as const;

/** The same limits in Meko's own meters, as a second lock. Learning takes a search, its replay and a few looks. */
export const liveLimits: Record<Meter, number> = {
  turns: ALLOWANCE.trace.ever,
  memoryAdds: ALLOWANCE.share.ever,
  contextSearches: ALLOWANCE.ask.ever + 5 * ALLOWANCE.learn.ever,
  memorySearches: 0,
  knowledgeSearches: 0,
};

type Spending = keyof typeof ALLOWANCE;
/** What a visitor asks for. A trace is saved for them, and nobody has to hear when it is not. */
type Refusable = Exclude<Spending, 'trace'>;

const MAX_TEXT = 12_000;
const MAX_IMAGE = 2_000_000;
const MAX_PAGES = 12;
const DAY = 86_400;
/** How long a card, the lessons and the list of cards stay in this server's own memory. */
const FRESH = 10 * 60_000;
const BRIEFLY = 30_000;

const SPENT: Record<Refusable, string> = {
  read: 'That is enough pages for today. Choose the treatment from the list and tick what your file shows.',
  decide: 'The agents have answered enough for today. The count on this page still works.',
  letter: 'That is enough letters for today.',
  ask: 'The live memory has answered enough for today.',
  learn: 'The memory has learned enough for today.',
  lesson: 'That is enough lessons for today.',
  share: 'That is enough lessons for today.',
};

const NO_MODEL = 'Reading pages is off here. Choose the treatment from the list and tick what your file shows.';
const NO_MEMORY = 'The live memory is not connected here.';

/** One line of the live run, as the page receives it. */
export type Live =
  | { step: 'librarian'; query: string }
  | ({ step: 'found'; from: 'meko' | 'archive' } & Recall)
  | { step: 'examiner' }
  | { step: 'decided'; decided: Decided; lessons: SharedLesson[]; statements: Asked[]; ms: number }
  | { step: 'trace'; conversation: string; message: string }
  | { step: 'failed'; error: string };

const object = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
const text = (value: unknown, most = 300): string => (typeof value === 'string' ? value.trim().slice(0, most) : '');
const list = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.slice(0, 40).map(object) : [];

export function createApp(options: ServerOptions): Hono {
  const { index, archive, weights, topic, counter, models, meko, database } = options;
  const today = options.today ?? (() => new Date().toISOString().slice(0, 10));
  const app = new Hono();

  /** Counts one use. Every limit has to hold: this visitor today, everyone today, everyone ever. */
  const allowed = (c: Context, what: Spending): Promise<boolean> => {
    const limit = ALLOWANCE[what];
    const day = today();
    const visitor = c.req.header('cf-connecting-ip') ?? 'local';
    return counter.spend([
      { name: `${what}:${day}:${visitor}`, most: limit.visitor, seconds: DAY },
      { name: `${what}:${day}`, most: limit.day, seconds: DAY },
      { name: what, most: limit.ever },
    ]);
  };

  app.get('/api/health', (c) =>
    c.json({ ok: true, models: Boolean(models), memory: Boolean(meko), database: Boolean(database) }),
  );

  /** Reads one page: the treatment, what the page documents, and what a denial letter itself asks for. */
  app.post('/api/read', async (c) => {
    if (!models) return c.json({ error: NO_MODEL }, 503);
    const body = object(await c.req.json().catch(() => null));
    const image = typeof body.image === 'string' ? body.image : null;
    const typed = typeof body.text === 'string' ? body.text.trim() : '';
    if (image) {
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(image)) return c.json({ error: 'Add a photo, or a PDF.' }, 415);
      if (image.length > MAX_IMAGE) return c.json({ error: 'That photo is too large.' }, 413);
    } else {
      if (typed.length < 40) return c.json({ error: 'Paste the letter, or a few lines of it.' }, 400);
      if (typed.length > MAX_TEXT) return c.json({ error: `Paste at most ${MAX_TEXT} characters at a time.` }, 413);
    }
    if (!(await allowed(c, 'read'))) return c.json({ error: SPENT.read }, 429);
    const answer = await models.read(image ? { image } : { text: typed }).catch(() => null);
    const words = image ? String(answer?.text ?? '').trim() : typed;
    if (!answer || words.length < 20) {
      return c.json({ error: 'This page could not be read. Try a sharper photo, or paste the text.' }, 502);
    }
    return c.json({
      text: words,
      treatment: answer.treatment ?? '',
      condition: answer.condition ?? '',
      topic: answer.treatment ? findTopic(await index(), answer.treatment) : null,
      proves: proven(answer.proves, words),
      asks: requested(answer.asks, words),
    });
  });

  const librarian = async (calls: Call[] = []) => {
    const { client, decisions } = meko as NonNullable<typeof meko>;
    const access = new Access('librarian', ['decisions'], client, { decisions, patient: '', clinic: '' });
    const conversation = String(
      (await access.tool('decisions', 'conversation_create', { title: 'A visitor’s question' })).id,
    );
    return { tools: new AgentTools(access, conversation, calls), access, conversation, calls };
  };

  const cards = new Map<string, { at: number; found: Recall }>();
  let lessonsKept: { at: number; lessons: SharedLesson[] } | null = null;

  const lessonsNow = async (tools?: AgentTools): Promise<SharedLesson[]> => {
    if (!meko) return [];
    if (!lessonsKept || Date.now() - lessonsKept.at > BRIEFLY) {
      const from = tools ?? (await librarian()).tools;
      lessonsKept = { at: Date.now(), lessons: readLessons(await from.memories('decisions', true)) };
    }
    return lessonsKept.lessons;
  };

  /** The card for a treatment: from Meko, taught on the spot when it is missing, or from the archive as a last resort. */
  const cardFor = async (
    c: Context,
    summary: TopicSummary,
    query: string,
    tools: AgentTools | null,
  ): Promise<{ found: Recall; from: 'meko' | 'archive' }> => {
    const kept = cards.get(summary.id);
    if (kept && Date.now() - kept.at < FRESH) return { found: { ...kept.found, query }, from: 'meko' };
    if (tools && (await allowed(c, 'ask'))) {
      try {
        const found = await recall(tools, query, summary, () => allowed(c, 'learn'));
        if (found.card !== '') {
          cards.set(summary.id, { at: Date.now(), found: { ...found, known: true, learned: undefined } });
          return { found, from: 'meko' };
        }
      } catch {
        // The same card can be written from the archive, so the visitor still gets an answer.
      }
    }
    return {
      found: { query, quality: '', known: false, score: 0, ms: 0, card: writeCard(summary) },
      from: 'archive',
    };
  };

  /**
   * Saves the live run as a turn in Meko. It says how the answer was reached and nothing of what the visitor's file
   * shows or lacks. The visitor has the answer by now, so a turn that cannot be saved is simply not shown.
   */
  const keepTurn = async (
    { access, conversation, calls }: Awaited<ReturnType<typeof librarian>>,
    summary: TopicSummary,
    from: 'meko' | 'archive',
    statements: readonly Asked[],
  ): Promise<{ conversation: string; message: string } | null> => {
    try {
      const turn = await access.tool('decisions', 'conversation_add_message', {
        conversation_id: conversation,
        input: `Which document does a file for ${summary.name} lack?`,
        output: `Named one document to add, from ${summary.won + summary.lost} decisions.`,
        reasoning: from === 'meko' ? 'Decided from the card this search brought back.' : 'Decided from the archive.',
        plan: ['search the shared memory', 'choose the document that fits', 'count who asked for it'],
        metadata: JSON.stringify({
          sources: [cardName(summary)],
          calls: calls.map((call) => call.tool),
          sql: forTrace(statements),
        }),
      });
      return { conversation, message: String(turn.message_id ?? turn.id ?? '') };
    } catch {
      return null;
    }
  };

  /**
   * The live run: the Librarian asks the shared memory, the Examiner decides, and the page hears about each step as it
   * happens. The memory is asked about a treatment and a condition. Nothing else of the visitor's file reaches it.
   */
  app.post('/api/decide', async (c) => {
    if (!models) return c.json({ error: NO_MODEL }, 503);
    const body = object(await c.req.json().catch(() => null));
    const known = typeof body.topic === 'string' ? (await index()).topics.get(body.topic) : undefined;
    if (!known) return c.json({ error: 'Unknown treatment.' }, 404);
    if (!(await allowed(c, 'decide'))) return c.json({ error: SPENT.decide }, 429);
    const kinds = (items: unknown) =>
      list(items).flatMap((item) =>
        isEvidenceKind(item.kind) ? [{ kind: item.kind, detail: text(item.detail), quote: text(item.quote, 400) }] : [],
      );
    const facts = kinds(body.facts);
    const treatment = text(body.treatment, 120) || known.name;
    const condition = text(body.condition, 160);
    return stream(c, async (out) => {
      const say = (line: Live) => out.write(`${JSON.stringify(line)}\n`);
      const opened = (await database?.().catch(() => null)) ?? null;
      try {
        const summary = await topic(known.id);
        const query = memoryQuestion(treatment, condition, known.parent === null ? known.name : '');
        await say({ step: 'librarian', query });
        const agent = meko ? await librarian().catch(() => null) : null;
        const { found, from } = await cardFor(c, summary, query, agent?.tools ?? null);
        const { card } = found;
        await say({ step: 'found', from, ...found });
        await say({ step: 'examiner' });
        const started = Date.now();
        const shown = new Set(facts.map((fact) => fact.kind));
        const { counts, naming, asked } = await countingFor(
          summary,
          { topic: known.id, treatment, condition, shown },
          archive,
          weights,
          opened,
        );
        const decided = await decide({
          request: treatment,
          condition,
          facts,
          asks: kinds(body.asks),
          card,
          counts,
          naming,
          config: models.config,
        });
        const lessons = agent
          ? (await lessonsNow(agent.tools).catch(() => [])).filter((lesson) => lesson.kind === decided.kind)
          : [];
        await say({ step: 'decided', decided, lessons, statements: asked(), ms: Date.now() - started });
        const saved = agent && (await allowed(c, 'trace')) ? await keepTurn(agent, summary, from, asked()) : null;
        if (saved) await say({ step: 'trace', ...saved });
      } catch {
        await say({ step: 'failed', error: 'The agents did not finish. The count on this page still works.' });
      } finally {
        await opened?.close().catch(() => undefined);
      }
    });
  });

  /** Drafts the appeal from the visitor's own pages and two real decisions. Nothing is kept. */
  app.post('/api/letter', async (c) => {
    if (!models) return c.json({ error: 'Writing letters is off here.' }, 503);
    const body = object(await c.req.json().catch(() => null));
    const pages = (Array.isArray(body.pages) ? body.pages : [])
      .map((page: unknown) => text(object(page).text, 3 * MAX_TEXT))
      .filter((page) => page !== '')
      .slice(0, MAX_PAGES);
    const { topics } = await index();
    if (typeof body.topic !== 'string' || !topics.has(body.topic) || !isEvidenceKind(body.kind) || pages.length === 0)
      return c.json({ error: 'Add the denial letter and at least one page of the file first.' }, 400);
    if (pages.join('').length > 3 * MAX_TEXT) return c.json({ error: 'That is too much text for one letter.' }, 413);
    if (!(await allowed(c, 'letter'))) return c.json({ error: SPENT.letter }, 429);
    const summary = await topic(body.topic);
    const facts = summary.kinds.find((item) => item.kind === body.kind);
    const near = (found: TopicSummary['guidelines'] | undefined, won: boolean) =>
      closest(found ?? [], text(body.condition), text(body.term, 60))
        .slice(0, 1)
        .map((item) => decisionSource({ ...item, won }));
    const sources = [
      ...pages.map((page, index) => ({ id: `p${index + 1}`, text: page })),
      ...near(facts?.gaps, false),
      ...near(facts?.wins, true),
    ];
    const added = sources.some((source) => source.id === body.added) ? String(body.added) : undefined;
    const written = await models.write(`Treatment: ${summary.name}.`, sources, added).catch(() => null);
    if (!written) return c.json({ error: 'The letter could not be written. Try again in a minute.' }, 502);
    return c.json(written);
  });

  /** What the shared memory holds right now: the lessons patients left, and the treatments nobody has asked about. */
  let cardsThere: { at: number; ids: Set<string> } | null = null;
  app.get('/api/memory', async (c) => {
    if (!meko) return c.json({ lessons: [], known: 0, unknown: [] });
    try {
      if (!cardsThere || Date.now() - cardsThere.at > BRIEFLY) {
        const there = await meko.client.documents(meko.decisions);
        cardsThere = { at: Date.now(), ids: new Set([...there.keys()].map((name) => name.replace(/\.md$/, ''))) };
      }
      const { topics } = await index();
      const treatments = [...topics.values()].filter((item) => item.parent !== null);
      const unknown = treatments
        .filter((item) => !cardsThere?.ids.has(item.id))
        .sort((a, b) => b.decided - a.decided)
        .map(({ id, name, decided }) => ({ id, name, decided }));
      return c.json({ lessons: await lessonsNow(), known: treatments.length - unknown.length, unknown });
    } catch {
      return c.json({ error: 'The live memory did not answer.' }, 502);
    }
  });

  /** Asks the memory about a treatment it has no card for, and lets the page watch it learn. */
  app.post('/api/memory/:topic', async (c) => {
    if (!meko) return c.json({ error: NO_MEMORY }, 503);
    const found = (await index()).topics.get(c.req.param('topic'));
    if (!found) return c.json({ error: 'Unknown treatment.' }, 404);
    if (!(await allowed(c, 'ask'))) return c.json({ error: SPENT.ask }, 429);
    try {
      const started = Date.now();
      const { tools } = await librarian();
      const summary = await topic(found.id);
      const answer = await recall(tools, memoryQuestion(found.name), summary, () => allowed(c, 'learn'));
      cardsThere = null;
      return c.json({ ...answer, took: Date.now() - started });
    } catch {
      return c.json({ error: 'The live memory did not answer.' }, 502);
    }
  });

  /** Drafts what the next patient can learn from the page a visitor found. Only a sealed draft can be shared. */
  app.post('/api/lesson', async (c) => {
    if (!models || !meko) return c.json({ error: NO_MEMORY }, 503);
    const body = object(await c.req.json().catch(() => null));
    const page = text(body.page, MAX_TEXT);
    if (!isEvidenceKind(body.kind) || page.length < 40) return c.json({ error: 'Add the page you found first.' }, 400);
    if (!(await allowed(c, 'lesson'))) return c.json({ error: SPENT.lesson }, 429);
    const { kind } = body;
    try {
      const {
        text: lesson,
        same,
        drafts,
      } = await models.teach(kind, { title: text(body.title, 80), text: page }, await lessonsNow());
      const refused = drafts.filter((draft) => draft.leaks.length > 0);
      if (!same && lesson === '') return c.json({ lesson: '', same: null, refused, ticket: '', seal: '' });
      // One draft is one yes, however often it is sent.
      const ticket = crypto.randomUUID();
      const mark = await seal(meko.secret, [kind, lesson, same?.id ?? '', ticket]);
      return c.json({ lesson, same, refused, ticket, seal: mark });
    } catch {
      return c.json({ error: 'No lesson could be written. Try again in a minute.' }, 502);
    }
  });

  app.post('/api/lesson/share', async (c) => {
    if (!meko) return c.json({ error: NO_MEMORY }, 503);
    const body = object(await c.req.json().catch(() => null));
    const parts = [body.kind, body.lesson, body.same, body.ticket].map((value) => String(value ?? ''));
    const [kind, lesson, same, ticket] = parts;
    if (!isEvidenceKind(kind) || !(await sealed(meko.secret, parts, String(body.seal ?? ''))))
      return c.json({ error: 'This lesson was not written here.' }, 403);
    if (!(await allowed(c, 'share'))) return c.json({ error: SPENT.share }, 429);
    try {
      const { tools } = await librarian();
      const text = same ? storedConfirmation(same, ticket) : storedLesson(kind, lesson);
      const there = await tools.memories('decisions', true);
      if (!there.some((item) => item.data?.trim() === text)) {
        const memory = await tools.remember('decisions', text);
        await tools.call('decisions', 'memory_promote', { memory_ids: [memory] });
      }
      lessonsKept = null;
      return c.json({ shared: true, lessons: await lessonsNow(tools) });
    } catch {
      return c.json({ error: 'The lesson could not be shared. Try again in a minute.' }, 502);
    }
  });

  app.notFound((c) => c.json({ error: 'Not found' }, 404));
  app.onError((_, c) => c.json({ error: 'Something went wrong here. Try again in a minute.' }, 500));
  return app;
}
