/** A small Meko that lives in the test: it really stores memories, documents and artifacts, one shelf per datapack. */
import { Budget, Meko } from '../src/meko/client.ts';

interface Shelf {
  memories: { id: string; data: string; agent: string; promoted: boolean }[];
  documents: Map<string, string>;
  artifacts: Map<string, string>;
}

export interface Call {
  name: string;
  args: Record<string, unknown>;
}

export interface MekoScript {
  /** How many looks at the search log come back without the newest search. */
  lag?: number;
  /** The datapack keeps no more replayed searches. */
  full?: boolean;
  /** Tools that fail, by name. */
  broken?: string[];
}

const LARGE = { turns: 99, memoryAdds: 99, contextSearches: 99, memorySearches: 9, knowledgeSearches: 99 };

export class MekoStandIn {
  readonly calls: Call[] = [];
  private readonly shelves = new Map<string, Shelf>();
  private readonly uploads = new Map<string, { pack: string; name: string }>();
  private searches: { query: string; at: number; score: number }[] = [];
  private looks = 0;
  private next = 0;

  private readonly script: MekoScript;

  constructor(script: MekoScript = {}) {
    this.script = script;
  }

  shelf(pack: string): Shelf {
    const found = this.shelves.get(pack) ?? { memories: [], documents: new Map(), artifacts: new Map() };
    this.shelves.set(pack, found);
    return found;
  }

  promote(pack: string, data: string): string {
    this.next += 1;
    const id = `memory-${this.next}`;
    this.shelf(pack).memories.push({ id, data, agent: 'learner', promoted: true });
    return id;
  }

  client(limits = LARGE): Meko {
    return new Meko({
      apiKey: 'k',
      budget: new Budget(limits),
      wait: async () => {},
      fetch: ((url: string, init?: RequestInit) => this.answer(String(url), init)) as typeof globalThis.fetch,
    });
  }

  /** Every document that shares a word of four letters with the query, the closest first. */
  private find(pack: string, query: string): { text: string; score: number }[] {
    const words = new Set(query.toLowerCase().match(/[a-z]{4,}/g) ?? []);
    return [...this.shelf(pack).documents.values()]
      .map((text) => ({
        text: text.replace(/^# /, 'Section: '),
        score:
          new Set((text.toLowerCase().match(/[a-z]{4,}/g) ?? []).filter((word) => words.has(word))).size / words.size,
      }))
      .filter((hit) => hit.score > 0)
      .sort((a, b) => b.score - a.score);
  }

  private tool(name: string, args: Record<string, unknown>): unknown {
    const pack = String(args.datapack_id);
    const { memories, artifacts } = this.shelf(pack);
    if (this.script.broken?.includes(name)) return { error: 'limit_reached' };
    if (this.script.full && name === 'selflearning_verify') return { error: 'LIMIT_REACHED' };
    this.next += 1;
    const id = `${name}-${this.next}`;
    switch (name) {
      case 'conversation_create':
        return { id };
      case 'conversation_add_message':
        return { message_id: id };
      case 'memory_add':
        memories.push({ id, data: String(args.text), agent: String(args.agent_id), promoted: false });
        return { results: [{ id }] };
      case 'memory_promote':
        for (const memory of memories) if ((args.memory_ids as string[]).includes(memory.id)) memory.promoted = true;
        return { ok: true };
      case 'memory_get_all': {
        const asked = memories.filter((memory) => memory.promoted === Boolean(args.promoted)).reverse();
        const size = Number(args.page_size);
        const page = asked.slice((Number(args.page) - 1) * size, Number(args.page) * size);
        return {
          [args.promoted ? 'promoted_memories' : 'memories']: page,
          total_pages: Math.max(1, Math.ceil(asked.length / size)),
        };
      }
      case 'artifact_put': {
        const content = String(args.content_base64);
        artifacts.set(`hash-${content.length}-${artifacts.size}`, content);
        return { content_hash: [...artifacts.keys()].at(-1) };
      }
      case 'artifact_get':
        return { content_base64: artifacts.get(String(args.content_hash)) };
      case 'context_search': {
        const hits = this.find(pack, String(args.query));
        this.searches.push({ query: String(args.query), at: Date.now(), score: hits[0]?.score ?? 0 });
        return {
          match_quality: hits.length > 0 ? 'high' : 'low',
          results: { knowledge_base: hits.map((hit) => ({ chunk_text: hit.text, rerank_score: hit.score })) },
        };
      }
      case 'knowledgebase_search':
        return {
          results: this.find(pack, String(args.query)).map((hit) => ({
            chunk_text: hit.text,
            rerank_score: hit.score,
          })),
        };
      case 'selflearning_query_log': {
        this.looks += 1;
        const rows = this.searches.map(({ query, at }, index) => ({
          id: `log-${index}`,
          query,
          searched_at: new Date(at).toISOString(),
        }));
        // The log lags behind, and already holds the same words from an hour ago.
        const old = rows.map((row) => ({
          ...row,
          id: 'log-old',
          searched_at: new Date(Date.now() - 3_600_000).toISOString(),
        }));
        return { rows: this.looks > (this.script.lag ?? 0) ? [...rows, ...old] : old };
      }
      case 'selflearning_verify': {
        const search = this.searches[Number(String(args.log_id).replace('log-', ''))];
        const score = this.find(pack, search?.query ?? '')[0]?.score ?? 0;
        return {
          outcome: 'improved',
          before: { best_score: search?.score },
          after: { band: 'high', best_score: score },
        };
      }
      default:
        return { ok: true };
    }
  }

  private async answer(url: string, init?: RequestInit): Promise<Response> {
    if (url.endsWith('/mcp')) {
      const { params } = JSON.parse(String(init?.body));
      this.calls.push({ name: params.name, args: params.arguments });
      const text = JSON.stringify(this.tool(params.name, params.arguments));
      return Response.json({ result: { content: [{ type: 'text', text }] } });
    }
    const pack = /datapacks\/([^/]+)/.exec(url)?.[1] ?? '';
    if (url.includes('upload-url')) {
      const { filename } = JSON.parse(String(init?.body));
      this.uploads.set(`key/${filename}`, { pack, name: filename });
      return Response.json({
        data: { url: `https://store.example/${filename}`, key: `key/${filename}`, already_uploaded: false },
      });
    }
    if (url.startsWith('https://store.example/')) {
      const form = init?.body;
      if (!(form instanceof FormData)) throw new Error('an upload without a form');
      const file = form.get('file') as File;
      const upload = this.uploads.get(`key/${url.split('/').pop()}`);
      if (upload) this.shelf(upload.pack).documents.set(upload.name, await file.text());
      return new Response(null, { status: 204 });
    }
    if (url.includes('document-status')) return Response.json({ data: { state: 'completed' } });
    if (url.includes('/documents?')) {
      const items = [...this.shelf(pack).documents.keys()].map((name) => ({
        document_name: `path/${name}`,
        status: 'COMPLETED',
      }));
      return Response.json({ data: { items, has_more: false } });
    }
    throw new Error(`unexpected address ${url}`);
  }
}

/** Answers the model's address with whatever `reply` makes of the prompt. */
export const modelAnswer = (
  init: RequestInit | undefined,
  reply: (system: string, user: string) => unknown,
): Response => {
  const { messages } = JSON.parse(String(init?.body));
  const content = JSON.stringify(reply(messages[0].content, messages[1].content));
  return Response.json({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
};
