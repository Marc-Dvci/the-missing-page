/**
 * Talks to Meko: the MCP endpoint for memory, search and conversations, and the REST API for files and traces.
 *
 * Two rules live here because every agent goes through this file:
 * - an agent can only open the datapacks on its own list (`Access`);
 * - every metered call is counted against the plan's lifetime allowance before it is sent (`Budget`).
 */

const MCP_URL = 'https://mcp.mekodata.ai/mcp';
const REST_URL = 'https://api.mekodata.ai/api/v1';
const USER_AGENT = 'the-missing-page/1.0';

export type Meter = 'turns' | 'memoryAdds' | 'contextSearches' | 'memorySearches' | 'knowledgeSearches';

const METER_OF: Record<string, Meter> = {
  conversation_add_message: 'turns',
  memory_add: 'memoryAdds',
  context_search: 'contextSearches',
  selflearning_verify: 'contextSearches',
  memory_search: 'memorySearches',
  knowledgebase_search: 'knowledgeSearches',
};

/** With pauses that double, the last try comes about fifty seconds after the first. */
const TRIES = 6;

/** Tools that don't accept the name of the agent. */
const NO_AGENT = /^(track_token_usage|selflearning_|project_|datapack_|knowledgebase_delete_document)/;

export class BudgetSpent extends Error {
  constructor(meter: Meter, limit: number) {
    super(`the ${meter} budget of ${limit} is spent`);
    this.name = 'BudgetSpent';
  }
}

export class AccessRefused extends Error {
  readonly agent: string;
  readonly pack: string;

  constructor(agent: string, pack: string) {
    super(`${agent} may not open the ${pack} datapack`);
    this.name = 'AccessRefused';
    this.agent = agent;
    this.pack = pack;
  }
}

export class MekoError extends Error {
  readonly code: string;

  constructor(code: string, detail: string) {
    super(`${code}: ${detail}`);
    this.name = 'MekoError';
    this.code = code;
  }
}

/** Counts metered calls. `save` lets the caller keep the total between runs, since the allowance never renews. */
export class Budget {
  readonly used: Record<Meter, number>;
  private readonly limits: Record<Meter, number>;
  private readonly save: (spent: Meter, used: Record<Meter, number>) => void;

  constructor(
    limits: Record<Meter, number>,
    used: Partial<Record<Meter, number>> = {},
    save: (spent: Meter, used: Record<Meter, number>) => void = () => {},
  ) {
    this.limits = limits;
    this.used = { turns: 0, memoryAdds: 0, contextSearches: 0, memorySearches: 0, knowledgeSearches: 0, ...used };
    this.save = save;
  }

  spend(meter: Meter): void {
    if (this.used[meter] >= this.limits[meter]) throw new BudgetSpent(meter, this.limits[meter]);
    this.used[meter] += 1;
    this.save(meter, this.used);
  }
}

export interface MekoOptions {
  apiKey: string;
  budget: Budget;
  fetch?: typeof fetch;
  /** Pause between retries, replaced in tests. */
  wait?: (ms: number) => Promise<void>;
}

export type Json = Record<string, unknown>;

export class Meko {
  readonly budget: Budget;
  private readonly apiKey: string;
  private readonly fetch: typeof fetch;
  readonly wait: (ms: number) => Promise<void>;
  private nextId = 1;

  constructor(options: MekoOptions) {
    this.apiKey = options.apiKey;
    this.budget = options.budget;
    this.fetch = options.fetch ?? ((...args) => fetch(...args));
    this.wait = options.wait ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  }

  private headers(): Record<string, string> {
    return { Authorization: `Bearer ${this.apiKey}`, 'User-Agent': USER_AGENT, 'Content-Type': 'application/json' };
  }

  /** Calls one MCP tool and returns its JSON answer. A tool that reports an error raises it. */
  async tool(name: string, args: Json): Promise<Json> {
    const meter = METER_OF[name];
    if (meter) this.budget.spend(meter);
    const read = async (response: Response) => readRpc(await response.text());
    const message = await this.send(MCP_URL, read, {
      method: 'POST',
      headers: { ...this.headers(), Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: this.nextId++,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    });
    if (message.error) throw new MekoError('RPC', JSON.stringify(message.error).slice(0, 300));
    return readToolResult(message.result as Json);
  }

  /** Calls the REST API and returns `data`. */
  async rest<T = Json>(method: string, path: string, body?: unknown): Promise<T> {
    const read = async (response: Response) =>
      (await response.json()) as { data: T; error?: { code: string; message: string } };
    const answer = await this.send(`${REST_URL}${path}`, read, {
      method,
      headers: this.headers(),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (answer.error) throw new MekoError(answer.error.code, answer.error.message);
    return answer.data;
  }

  /** Uploads a text file to a datapack's knowledge base and waits until it is searchable. */
  async uploadKnowledge(datapackId: string, filename: string, content: string): Promise<string> {
    const bytes = new TextEncoder().encode(content);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const ticket = await this.rest<{
      url: string;
      key: string;
      fields?: Record<string, string>;
      already_uploaded: boolean;
    }>('POST', `/datapacks/${datapackId}/knowledge-bases/upload-url`, {
      filename,
      size: bytes.length,
      content_hash: hash,
    });
    if (!ticket.already_uploaded) {
      const form = new FormData();
      for (const [name, value] of Object.entries(ticket.fields ?? {})) form.append(name, value);
      form.append('file', new Blob([bytes]), filename);
      const stored = await this.send(ticket.url, async (response) => response, { method: 'POST', body: form });
      if (!stored.ok) throw new MekoError('UPLOAD', `storage answered ${stored.status}`);
    }
    return ticket.key;
  }

  /** Every document of a datapack's knowledge base by file name, with whether it can be searched yet. */
  async documents(datapackId: string): Promise<Map<string, boolean>> {
    const all = new Map<string, boolean>();
    for (let page = 1, more = true; more; page += 1) {
      const list = await this.rest<{ items: { document_name: string; status: string }[]; has_more: boolean }>(
        'GET',
        `/datapacks/${datapackId}/knowledge-bases/documents?page=${page}&page_size=200`,
      );
      // Meko puts the storage path before the name.
      for (const item of list.items) all.set(item.document_name.replace(/^.*\//, ''), item.status === 'COMPLETED');
      more = list.has_more;
    }
    return all;
  }

  async uploadState(datapackId: string, key: string): Promise<string> {
    const path = `/datapacks/${datapackId}/knowledge-bases/document-status?document_key=${encodeURIComponent(key)}`;
    try {
      return (await this.rest<{ state: string }>('GET', path)).state;
    } catch (error) {
      // While a file moves from storage to the index, neither side knows it for a moment.
      if (error instanceof MekoError && error.code === 'NOT_FOUND') return 'indexing';
      throw error;
    }
  }

  /** Sends a request, trying again on rate limits, server errors, dropped connections and answers cut short. */
  private async send<T>(url: string, read: (response: Response) => Promise<T>, init: RequestInit): Promise<T> {
    let last: unknown;
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      if (attempt > 0) await this.wait(800 * 2 ** attempt);
      try {
        const response = await this.fetch(url, { ...init, signal: AbortSignal.timeout(60_000) });
        if (response.status !== 429 && response.status < 500) return await read(response);
        last = new MekoError('HTTP', `${response.status} from ${new URL(url).pathname}`);
      } catch (error) {
        last = error;
      }
    }
    throw last;
  }
}

/** The MCP endpoint answers either plain JSON or a stream of `data:` lines. */
export function readRpc(body: string): Json {
  const line = body.split('\n').find((candidate) => candidate.startsWith('data:'));
  return JSON.parse(line ? line.slice(5) : body) as Json;
}

export function readToolResult(result: Json): Json {
  const content = (result.content ?? []) as { type: string; text?: string }[];
  const text = content.map((part) => part.text ?? '').join('');
  const value: unknown = result.structuredContent ?? safeJson(text);
  const answer: Json =
    typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : { value };
  if (result.isError || typeof answer.error === 'string') {
    throw new MekoError(String(answer.error ?? 'TOOL'), String(answer.detail ?? text).slice(0, 300));
  }
  return answer;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** In one case there is one shared memory, one patient and one clinic. No other patient's file can be named. */
export type PackName = 'decisions' | 'patient' | 'clinic';

/** A view of Meko for one agent, limited to the datapacks on its list. Anything else is refused before it is sent. */
export class Access {
  readonly agent: string;
  readonly allowed: readonly PackName[];
  private readonly meko: Meko;
  private readonly packs: Record<PackName, string>;
  private readonly onRefusal: (refusal: AccessRefused) => void;

  constructor(
    agent: string,
    allowed: readonly PackName[],
    meko: Meko,
    packs: Record<PackName, string>,
    onRefusal: (refusal: AccessRefused) => void = () => {},
  ) {
    this.agent = agent;
    this.allowed = allowed;
    this.meko = meko;
    this.packs = packs;
    this.onRefusal = onRefusal;
  }

  private open(pack: PackName): string {
    if (this.allowed.includes(pack)) return this.packs[pack];
    const refusal = new AccessRefused(this.agent, pack);
    this.onRefusal(refusal);
    throw refusal;
  }

  tool(pack: PackName, name: string, args: Json): Promise<Json> {
    const datapack = this.open(pack);
    return this.meko.tool(name, {
      ...args,
      datapack_id: datapack,
      ...(NO_AGENT.test(name) ? {} : { agent_id: this.agent }),
    });
  }

  wait(ms: number): Promise<void> {
    return this.meko.wait(ms);
  }

  async upload(pack: PackName, filename: string, content: string): Promise<string> {
    return this.meko.uploadKnowledge(this.open(pack), filename, content);
  }

  uploadState(pack: PackName, key: string): Promise<string> {
    return this.meko.uploadState(this.open(pack), key);
  }

  rest<T>(
    pack: PackName,
    method: string,
    path: (datapackId: string) => string,
    body?: (datapackId: string) => unknown,
  ) {
    const id = this.open(pack);
    return this.meko.rest<T>(method, path(id), body?.(id));
  }
}
