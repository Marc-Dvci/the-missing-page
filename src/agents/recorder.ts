/** Gives an agent its view of Meko and writes down every call, so a step can be shown and checked afterwards. */
import type { Statement } from '../db/ledger.ts';
import { usage } from '../llm/client.ts';
import { Access, type AccessRefused, type Json, type Meko, type PackName } from '../meko/client.ts';
import { type AgentName, type Call, MAY_OPEN, type Step } from './run-log.ts';

export interface SearchAnswer {
  quality: string;
  hint: string;
  hits: { source: string; text: string; score?: number }[];
}

export class Recorder {
  readonly steps: Step[] = [];
  readonly refusals: { agent: string; pack: string }[] = [];
  private readonly meko: Meko;
  private readonly packs: Record<PackName, string>;
  private readonly conversations = new Map<string, string>();
  private readonly model: string;

  constructor(meko: Meko, packs: Record<PackName, string>, model: string) {
    this.meko = meko;
    this.packs = packs;
    this.model = model;
  }

  /** Runs one step of one agent and stores it as a turn of its Meko conversation. */
  async step(
    agent: AgentName,
    home: PackName,
    title: string,
    work: (tools: AgentTools) => Promise<{ summary: string; reasoning: string; plan?: string[]; sources?: string[] }>,
  ): Promise<Step> {
    const access = new Access(agent, MAY_OPEN[agent], this.meko, this.packs, (refusal: AccessRefused) =>
      this.refusals.push({ agent: refusal.agent, pack: refusal.pack }),
    );
    const conversation = await this.conversation(access, agent, home);
    const calls: Call[] = [];
    const before = { ...usage };
    const tools = new AgentTools(access, conversation, calls);
    const { summary, reasoning, plan, sources } = await work(tools);
    const tokens = { input: usage.input - before.input, output: usage.output - before.output };
    const saved = await access.tool(home, 'conversation_add_message', {
      conversation_id: conversation,
      input: title,
      output: summary,
      reasoning,
      ...(plan ? { plan } : {}),
      metadata: JSON.stringify({
        sources: sources ?? [],
        calls: calls.map((call) => call.tool),
        // The exact statements behind any count the agent gives.
        sql: calls.flatMap((call) => (call.statement ? [call.statement] : [])),
      }),
    });
    const message = String(saved.message_id ?? saved.id ?? '');
    if (tokens.input > 0) {
      await access.tool(home, 'track_token_usage', {
        conversation_id: conversation,
        name: 'LLM Response',
        input_tokens: tokens.input,
        output_tokens: tokens.output,
        model: this.model,
        message_id: message,
      });
    }
    const step: Step = {
      agent,
      title,
      summary,
      reasoning,
      calls,
      tokens,
      trace: { conversation, message, pack: home },
    };
    this.steps.push(step);
    return step;
  }

  private async conversation(access: Access, agent: AgentName, home: PackName): Promise<string> {
    const key = `${agent}@${home}`;
    const open = this.conversations.get(key);
    if (open) return open;
    const created = await access.tool(home, 'conversation_create', { title: `The Missing Page: ${agent}` });
    const id = String(created.id);
    this.conversations.set(key, id);
    return id;
  }
}

/** What an agent can do inside a step. */
export class AgentTools {
  private readonly access: Access;
  private readonly conversation: string;
  private readonly calls: Call[];

  constructor(access: Access, conversation: string, calls: Call[]) {
    this.access = access;
    this.conversation = conversation;
    this.calls = calls;
  }

  /** Writes down a statement the agent ran on the archive. */
  async count<T extends { statement: Statement }>(asked: Promise<T>): Promise<T> {
    const answer = await asked;
    const { statement } = answer;
    this.calls.push({ tool: 'sql', pack: 'decisions', ms: statement.ms, note: statement.purpose, statement });
    return answer;
  }

  wait(ms: number): Promise<void> {
    return this.access.wait(ms);
  }

  async call(pack: PackName, tool: string, args: Json, note?: string): Promise<Json> {
    const started = Date.now();
    const answer = await this.access.tool(pack, tool, { conversation_id: this.conversation, ...args });
    this.calls.push({ tool, pack, ms: Date.now() - started, ...(note ? { note } : {}) });
    return answer;
  }

  /** Searches one datapack's documents, on Meko's own meter for them. */
  async lookUp(pack: PackName, query: string, limit = 5): Promise<string[]> {
    const started = Date.now();
    const { results = [] } = (await this.access.tool(pack, 'knowledgebase_search', {
      conversation_id: this.conversation,
      query,
      limit,
    })) as { results?: { chunk_text?: string; rerank_score?: number }[] };
    const hits = results.map((hit) => ({ source: 'knowledge', text: hit.chunk_text ?? '', score: hit.rerank_score }));
    this.calls.push({
      tool: 'knowledgebase_search',
      pack,
      ms: Date.now() - started,
      results: hits.slice(0, 4).map((hit) => ({ ...hit, text: hit.text.slice(0, 400) })),
      note: query,
    });
    return hits.map((hit) => hit.text);
  }

  /** Every memory of a datapack, page by page. `promoted` reads the lessons shared with everyone. */
  async memories(pack: PackName, promoted = false): Promise<{ id?: string; data?: string }[]> {
    const all: { id?: string; data?: string }[] = [];
    for (let page = 1, pages = 1; page <= pages; page += 1) {
      const answer = await this.call(
        pack,
        'memory_get_all',
        { page, page_size: 100, ...(promoted ? { promoted } : {}) },
        promoted ? 'lessons shared by patients' : 'facts of the file',
      );
      pages = Number(answer.total_pages ?? 1);
      all.push(...((answer.memories ?? answer.promoted_memories ?? []) as { id?: string; data?: string }[]));
    }
    return all;
  }

  /** Stores a page exactly as it is and returns the hash that brings it back. */
  async keep(pack: PackName, filename: string, content: string): Promise<string> {
    const stored = await this.call(
      pack,
      'artifact_put',
      {
        filename,
        content_type: 'text/markdown',
        content_base64: btoa(String.fromCharCode(...new TextEncoder().encode(content))),
      },
      filename,
    );
    return String(stored.content_hash ?? '');
  }

  async fetch(pack: PackName, hash: string, name: string): Promise<string> {
    const stored = await this.call(pack, 'artifact_get', { content_hash: hash }, name);
    return new TextDecoder().decode(
      Uint8Array.from(atob(String(stored.content_base64 ?? '')), (letter) => letter.charCodeAt(0)),
    );
  }

  /** `only` limits the search to one source, so that an old conversation can't pass for a document. */
  async search(pack: PackName, query: string, limit = 5, only?: 'knowledge_base'): Promise<SearchAnswer> {
    const started = Date.now();
    const answer = await this.access.tool(pack, 'context_search', {
      conversation_id: this.conversation,
      query,
      limit,
      ...(only ? { force_source: only } : {}),
    });
    const read = readSearch(answer);
    this.calls.push({
      tool: 'context_search',
      pack,
      ms: Date.now() - started,
      quality: read.quality,
      hint: read.hint,
      results: read.hits.slice(0, 4).map((hit) => ({ ...hit, text: hit.text.slice(0, 400) })),
      note: query,
    });
    return read;
  }

  async remember(pack: PackName, text: string, metadata: Json = {}): Promise<string> {
    const answer = await this.call(pack, 'memory_add', { text, metadata: JSON.stringify(metadata) }, text);
    const results = (answer.results ?? answer.memories ?? []) as { id?: string; memory_id?: string }[];
    return String(results[0]?.id ?? results[0]?.memory_id ?? answer.id ?? answer.memory_id ?? '');
  }

  /** Adds a document to a datapack and waits until it can be searched. */
  async file(pack: PackName, filename: string, content: string): Promise<void> {
    const started = Date.now();
    const key = await this.access.upload(pack, filename, content);
    let state = 'indexing';
    while (state !== 'completed') {
      if (Date.now() - started > 120_000 || ['failed', 'abandoned', 'oversized'].includes(state)) {
        throw new Error(`${filename} is ${state}`);
      }
      await this.access.wait(1500);
      state = await this.access.uploadState(pack, key);
    }
    this.calls.push({ tool: 'knowledgebase_upload_document', pack, ms: Date.now() - started, note: filename });
  }
}

interface RawSearch {
  match_quality?: string;
  agent_hint?: string;
  results?: {
    knowledge_base?: { chunk_text?: string; rerank_score?: number }[];
    memory?: { memory?: string; text?: string; score?: number }[] | { results?: { memory?: string; score?: number }[] };
  };
}

export function readSearch(answer: Json): SearchAnswer {
  const { match_quality, agent_hint, results } = answer as RawSearch;
  const memory = Array.isArray(results?.memory) ? results.memory : (results?.memory?.results ?? []);
  return {
    quality: match_quality ?? 'low',
    hint: agent_hint ?? '',
    hits: [
      ...(results?.knowledge_base ?? []).map((hit) => ({
        source: 'knowledge',
        text: hit.chunk_text ?? '',
        ...(hit.rerank_score === undefined ? {} : { score: hit.rerank_score }),
      })),
      ...memory.map((hit) => ({
        source: 'memory',
        text: hit.memory ?? ('text' in hit ? String(hit.text ?? '') : ''),
        ...(hit.score === undefined ? {} : { score: hit.score }),
      })),
    ].filter((hit) => hit.text !== ''),
  };
}
