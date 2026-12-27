import { describe, expect, it, vi } from 'vitest';
import {
  Access,
  AccessRefused,
  Budget,
  BudgetSpent,
  Meko,
  MekoError,
  type Meter,
  type PackName,
  readRpc,
} from '../src/meko/client.ts';

const LIMITS: Record<Meter, number> = {
  turns: 2,
  memoryAdds: 2,
  contextSearches: 2,
  memorySearches: 2,
  knowledgeSearches: 2,
};
const PACKS: Record<PackName, string> = { decisions: 'd-1', patient: 'p-1', clinic: 'c-1' };

const answer = (value: unknown, extra = {}) =>
  new Response(
    `event: message\ndata: ${JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify(value) }], ...extra } })}\n\n`,
  );

function open(...responses: (Response | Error)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const queue = [...responses];
  const send = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = queue.shift() ?? answer({ ok: true });
    if (next instanceof Error) throw next;
    return next;
  });
  const saved: Record<Meter, number>[] = [];
  const budget = new Budget(LIMITS, {}, (_, used) => saved.push({ ...used }));
  const meko = new Meko({ apiKey: 'mko_tkn_test', budget, fetch: send as typeof fetch, wait: async () => {} });
  return { meko, calls, saved, budget };
}

const sent = (call: { init: RequestInit }) => JSON.parse(String(call.init.body));

describe('Meko.tool', () => {
  it('calls the tool by name and reads the streamed answer', async () => {
    const { meko, calls } = open(answer({ match_quality: 'high' }));
    expect(await meko.tool('context_search', { query: 'x' })).toEqual({ match_quality: 'high' });
    expect(calls[0].url).toBe('https://mcp.mekodata.ai/mcp');
    expect(sent(calls[0]).params).toEqual({ name: 'context_search', arguments: { query: 'x' } });
  });

  it('raises the error a tool reports inside a normal answer', async () => {
    const { meko } = open(answer({ error: 'free_tier_limit_reached', detail: 'context searches' }));
    await expect(meko.tool('context_search', {})).rejects.toMatchObject({ code: 'free_tier_limit_reached' });
  });

  it('raises a refused call', async () => {
    const { meko } = open(answer('bad argument', { isError: true }));
    await expect(meko.tool('memory_add', {})).rejects.toBeInstanceOf(MekoError);
  });

  it('raises a protocol error', async () => {
    const { meko } = open(new Response(JSON.stringify({ error: { code: -32602 } })));
    await expect(meko.tool('memory_add', {})).rejects.toThrow(/-32602/);
  });

  it('tries again after a rate limit and after a dropped connection', async () => {
    const { meko, calls } = open(new Response('', { status: 429 }), new Error('socket closed'), answer({ id: 'c' }));
    expect(await meko.tool('conversation_create', {})).toEqual({ id: 'c' });
    expect(calls).toHaveLength(3);
  });

  it('gives up after six attempts', async () => {
    const { meko, calls } = open(...Array.from({ length: 6 }, () => new Response('', { status: 503 })));
    await expect(meko.tool('conversation_create', {})).rejects.toThrow(/503/);
    expect(calls).toHaveLength(6);
  });
});

describe('an answer cut short', () => {
  it('is asked for again', async () => {
    const { meko, calls } = open(new Response(''), answer({ ok: true }));
    expect(await meko.tool('conversation_create', {})).toEqual({ ok: true });
    expect(calls).toHaveLength(2);
  });
});

describe('Budget', () => {
  it('stops before the call that would pass the allowance, and keeps the count', async () => {
    const { meko, calls, saved } = open();
    await meko.tool('context_search', {});
    await meko.tool('selflearning_verify', {});
    await expect(meko.tool('context_search', {})).rejects.toBeInstanceOf(BudgetSpent);
    expect(calls).toHaveLength(2);
    expect(saved.at(-1)?.contextSearches).toBe(2);
  });

  it('continues from what earlier runs used', () => {
    const budget = new Budget(LIMITS, { turns: 2 });
    expect(() => budget.spend('turns')).toThrow(BudgetSpent);
  });

  it('does not count calls that are free', async () => {
    const { meko, budget } = open();
    await meko.tool('conversation_create', {});
    expect(Object.values(budget.used).every((used) => used === 0)).toBe(true);
  });
});

describe('Access', () => {
  it('sends the agent’s name and the datapack it asked for', async () => {
    const { meko, calls } = open();
    await new Access('clinic', ['clinic'], meko, PACKS).tool('clinic', 'context_search', { query: 'fill history' });
    expect(sent(calls[0]).params.arguments).toEqual({ query: 'fill history', agent_id: 'clinic', datapack_id: 'c-1' });
  });

  it('refuses a datapack that is not on the agent’s list, before anything is sent', async () => {
    const { meko, calls } = open();
    const refusals: AccessRefused[] = [];
    const clinic = new Access('clinic', ['clinic'], meko, PACKS, (refusal) => refusals.push(refusal));
    expect(() => clinic.tool('patient', 'context_search', {})).toThrow(AccessRefused);
    expect(() => clinic.rest('decisions', 'GET', (id) => `/datapacks/${id}`)).toThrow(AccessRefused);
    await expect(clinic.upload('patient', 'x.md', 'x')).rejects.toBeInstanceOf(AccessRefused);
    expect(calls).toHaveLength(0);
    expect(refusals.map((refusal) => refusal.pack)).toEqual(['patient', 'decisions', 'patient']);
  });

  it('leaves out the agent’s name for tools that do not take it', async () => {
    const { meko, calls } = open();
    await new Access('writer', ['patient'], meko, PACKS).tool('patient', 'track_token_usage', { input_tokens: 5 });
    expect(sent(calls[0]).params.arguments).toEqual({ input_tokens: 5, datapack_id: 'p-1' });
  });
});

describe('files', () => {
  const ticket = (already = false) =>
    new Response(
      JSON.stringify({
        data: { url: 'https://store.example/', key: 'k/1', fields: { policy: 'p' }, already_uploaded: already },
      }),
    );

  it('sends the exact bytes to storage and never the key', async () => {
    const { meko, calls } = open(ticket(), new Response(null, { status: 204 }));
    expect(await meko.uploadKnowledge('d-1', 'card.md', 'hello')).toBe('k/1');
    expect(sent(calls[0])).toEqual({
      filename: 'card.md',
      size: 5,
      content_hash: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    });
    expect(calls[1].init.headers).toBeUndefined();
    expect([...(calls[1].init.body as FormData).keys()]).toEqual(['policy', 'file']);
  });

  it('skips storage when the same file is already there', async () => {
    const { meko, calls } = open(ticket(true));
    await meko.uploadKnowledge('d-1', 'card.md', 'hello');
    expect(calls).toHaveLength(1);
  });

  it('reads “not found” during the hand-over as still indexing', async () => {
    const { meko } = open(new Response(JSON.stringify({ data: null, error: { code: 'NOT_FOUND', message: '' } })));
    expect(await meko.uploadState('d-1', 'k/1')).toBe('indexing');
  });

  it('raises any other REST error', async () => {
    const { meko } = open(new Response(JSON.stringify({ data: null, error: { code: 'FORBIDDEN', message: 'no' } })));
    await expect(meko.uploadState('d-1', 'k/1')).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('readRpc', () => {
  it('reads plain JSON too', () => expect(readRpc('{"result":{}}')).toEqual({ result: {} }));
});
