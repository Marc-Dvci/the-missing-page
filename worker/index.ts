/** The site on Cloudflare: static files plus the small API. Counts live in one Durable Object, so limits hold. */
import { DurableObject } from 'cloudflare:workers';
import type { Hono } from 'hono';
import type { Archive } from '../src/core/archive.ts';
import type { TopicSummary } from '../src/core/card.ts';
import { type PackedArchive, type PackedIndex, unpackArchive, unpackIndex } from '../src/core/store.ts';
import type { TopicIndex } from '../src/core/topics.ts';
import type { Weights } from '../src/core/weigh.ts';
import { Ledger } from '../src/db/ledger.ts';
import { connecting } from '../src/db/open.ts';
import { Budget, Meko } from '../src/meko/client.ts';
import { createApp, type Limit, liveLimits, spendAll } from '../src/server/app.ts';
import { type ModelEnv, modelsFrom } from '../src/server/model.ts';

interface Env extends ModelEnv {
  ASSETS: Fetcher;
  COUNTS: DurableObjectNamespace<Counts>;
  MEKO_API_KEY?: string;
  MEKO_DECISIONS?: string;
  /** The archive in YugabyteDB, through Cloudflare's connection pool or by its own address. */
  HYPERDRIVE?: Hyperdrive;
  DATABASE_URL?: string;
}

const databaseOf = (env: Env): string | undefined => env.HYPERDRIVE?.connectionString ?? env.DATABASE_URL;

export class Counts extends DurableObject<Env> {
  /** One call for all the limits of a request, so that nothing else can be counted in between. */
  async spend(limits: Limit[]): Promise<boolean> {
    const now = Date.now();
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + 86_400_000);
    return spendAll(limits, async ({ name, seconds }) => {
      const found = await this.ctx.storage.get<{ total: number; until: number }>(name);
      const live =
        found && found.until > now
          ? found
          : { total: 0, until: seconds ? now + seconds * 1000 : Number.MAX_SAFE_INTEGER };
      live.total += 1;
      await this.ctx.storage.put(name, live);
      return live.total;
    });
  }

  /** Forgets visitors once their day is over. */
  override async alarm(): Promise<void> {
    const now = Date.now();
    const old = [...(await this.ctx.storage.list<{ until: number }>())].filter(([, value]) => value.until <= now);
    for (const [name] of old) await this.ctx.storage.delete(name);
    await this.ctx.storage.setAlarm(now + 86_400_000);
  }
}

/** Static files are asked for by path; the host in this address is never used. */
const FILES = 'https://files.invalid/data';

function open(env: Env): Hono {
  const database = databaseOf(env);
  let index: Promise<TopicIndex> | null = null;
  let archive: Promise<Archive> | null = null;
  const file = async <T>(path: string) => (await env.ASSETS.fetch(`${FILES}/${path}`)).json<T>();
  return createApp({
    counter: { spend: (limits) => env.COUNTS.get(env.COUNTS.idFromName('all')).spend(limits) },
    index: () => {
      index ??= file<PackedIndex>('names.json').then(unpackIndex);
      return index;
    },
    archive: () => {
      archive ??= file<PackedArchive>('archive.json').then(unpackArchive);
      return archive;
    },
    weights: () => file<Weights>('weights.json'),
    topic: (id) => file<TopicSummary>(`topics/${id}.json`),
    ...(database ? { database: connecting(database) } : {}),
    ...(env.MODEL_API_KEY ? { models: modelsFrom({ ...env }) } : {}),
    ...(env.MEKO_API_KEY && env.MEKO_DECISIONS
      ? {
          meko: {
            client: new Meko({ apiKey: env.MEKO_API_KEY, budget: new Budget(liveLimits) }),
            decisions: env.MEKO_DECISIONS,
            secret: env.MEKO_API_KEY,
          },
        }
      : {}),
  });
}

/** One app for as long as this copy of the worker lives, so that a card read once is not asked for again. */
let app: Hono | null = null;

export default {
  fetch(request, env) {
    app ??= open(env);
    return app.fetch(request);
  },

  /** One count a day: a free database that nobody asks anything is put to sleep. */
  async scheduled(_event, env) {
    const database = databaseOf(env);
    if (!database) return;
    const { query, close } = await connecting(database)();
    await new Ledger(query).rank('evolocumab', []).finally(close);
  },
} satisfies ExportedHandler<Env>;
