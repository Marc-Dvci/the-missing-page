/** The site on Cloudflare: static files plus the small API. Counts live in one Durable Object, so limits hold. */
import { DurableObject } from 'cloudflare:workers';
import type { Archive } from '../src/core/archive.ts';
import type { TopicSummary } from '../src/core/card.ts';
import { type PackedArchive, unpackArchive } from '../src/core/store.ts';
import { Budget, Meko } from '../src/meko/client.ts';
import { type Counter, createApp } from '../src/server/app.ts';
import { type ModelEnv, modelsFrom } from '../src/server/model.ts';

interface Env extends ModelEnv {
  ASSETS: Fetcher;
  COUNTS: DurableObjectNamespace<Counts>;
  MEKO_API_KEY?: string;
  MEKO_DECISIONS?: string;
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

let archive: Promise<Archive> | null = null;

export default {
  fetch(request, env) {
    const counter: Counter = {
      add: (name, seconds) => env.COUNTS.get(env.COUNTS.idFromName('all')).add(name, seconds),
    };
    const limits = { turns: 1, memoryAdds: 1, contextSearches: 4, memorySearches: 0, knowledgeSearches: 10 };
    const app = createApp({
      counter,
      archive: () => {
        archive ??= env.ASSETS.fetch(new URL('/data/archive.json', request.url))
          .then((response) => response.json<PackedArchive>())
          .then(unpackArchive);
        return archive;
      },
      topic: async (id) =>
        (await env.ASSETS.fetch(new URL(`/data/topics/${id}.json`, request.url))).json<TopicSummary>(),
      ...(env.MODEL_API_KEY ? { models: modelsFrom({ ...env }) } : {}),
      ...(env.MEKO_API_KEY && env.MEKO_DECISIONS
        ? {
            meko: {
              client: new Meko({ apiKey: env.MEKO_API_KEY, budget: new Budget(limits) }),
              decisions: env.MEKO_DECISIONS,
              secret: env.MEKO_API_KEY,
            },
          }
        : {}),
    });
    return app.fetch(request);
  },
} satisfies ExportedHandler<Env>;
