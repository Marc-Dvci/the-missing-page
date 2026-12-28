/** The site on Cloudflare: static files plus the small API. Counts live in one Durable Object, so limits hold. */
import { DurableObject } from 'cloudflare:workers';
import type { Hono } from 'hono';
import type { Archive } from '../src/core/archive.ts';
import type { TopicSummary } from '../src/core/card.ts';
import { type PackedArchive, unpackArchive } from '../src/core/store.ts';
import { Ledger } from '../src/db/ledger.ts';
import { connecting } from '../src/db/open.ts';
import { Budget, Meko } from '../src/meko/client.ts';
import { createApp, liveLimits } from '../src/server/app.ts';
import { type ModelEnv, modelsFrom } from '../src/server/model.ts';

interface Env extends ModelEnv {
  ASSETS: Fetcher;
  COUNTS: DurableObjectNamespace<Counts>;
  MEKO_API_KEY?: string;
  MEKO_DECISIONS?: string;
  /** The archive in YugabyteDB. */
  DATABASE_URL?: string;
}

export class Counts extends DurableObject<Env> {
  async add(name: string, seconds?: number): Promise<number> {
    const now = Date.now();
    const found = await this.ctx.storage.get<{ total: number; until: number }>(name);
    const live =
      found && found.until > now
        ? found
        : { total: 0, until: seconds ? now + seconds * 1000 : Number.MAX_SAFE_INTEGER };
    live.total += 1;
    await this.ctx.storage.put(name, live);
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + 86_400_000);
    return live.total;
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
  let archive: Promise<Archive> | null = null;
  const file = async <T>(path: string) => (await env.ASSETS.fetch(`${FILES}/${path}`)).json<T>();
  return createApp({
    counter: { add: (name, seconds) => env.COUNTS.get(env.COUNTS.idFromName('all')).add(name, seconds) },
    archive: () => {
      archive ??= file<PackedArchive>('archive.json').then(unpackArchive);
      return archive;
    },
    topic: (id) => file<TopicSummary>(`topics/${id}.json`),
    ...(env.DATABASE_URL ? { database: connecting(env.DATABASE_URL) } : {}),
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
    if (!env.DATABASE_URL) return;
    const { query, close } = await connecting(env.DATABASE_URL)();
    await new Ledger(query).rank('evolocumab', []).finally(close);
  },
} satisfies ExportedHandler<Env>;
