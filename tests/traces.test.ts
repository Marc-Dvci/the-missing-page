import { describe, expect, it } from 'vitest';
import type { Step } from '../src/agents/run-log.ts';
import { readTrace, readTraces } from '../src/agents/traces.ts';
import { Budget, Meko, type PackName } from '../src/meko/client.ts';

const PACKS: Record<PackName, string> = { decisions: 'D', patient: 'P', 'next-patient': 'N', clinic: 'C' };
const decision_trace = {
  plan: ['search', 'read'],
  kb_hits: [
    { document_name: 'a.md', score: 0.4 },
    { document_name: 'b.md', score: 0.7 },
    { document_name: 'a.md', score: 0.9 },
  ],
  processing_steps: [{ name: 'knowledgebase_search', duration_ms: 12, detail: '1 hit' }],
};
const spans = [
  { name: 'Execute Query (yugabytedb)', duration_ms: 3, input: 'BEGIN READ ONLY' },
  { name: 'Execute Query (yugabytedb)', duration_ms: 32, input: '\n  SELECT count(*) FROM memories' },
  { name: 'Execute Query (yugabytedb)', duration_ms: 54, input: 'WITH candidates AS (SELECT 1) SELECT 2' },
  { name: 'OpenAI Embedding', duration_ms: 209 },
];

describe('readTrace', () => {
  it('keeps each document once, with its best score', () => {
    expect(readTrace(decision_trace, spans).found).toEqual([
      { document: 'a.md', score: 0.9 },
      { document: 'b.md', score: 0.7 },
    ]);
  });

  it('counts the statements Meko ran, not its transactions', () => {
    expect(readTrace(decision_trace, spans)).toMatchObject({ queries: 2, queryMs: 86 });
  });
});

describe('readTraces', () => {
  const step = (): Step => ({
    agent: 'clinic',
    title: 't',
    summary: 's',
    reasoning: 'r',
    calls: [],
    tokens: { input: 0, output: 0 },
    trace: { conversation: 'c', message: 'm', pack: 'clinic' },
  });
  const meko = (ready: number) => {
    let asked = 0;
    const paths: string[] = [];
    const fetch = async (url: string) => {
      paths.push(new URL(url).pathname);
      if (url.endsWith('/trace')) return Response.json({ data: { spans } });
      asked += 1;
      return Response.json({ data: asked > ready ? { decision_trace } : {} });
    };
    const budget = new Budget({ turns: 0, memoryAdds: 0, contextSearches: 0, memorySearches: 0, knowledgeSearches: 0 });
    return {
      paths,
      client: new Meko({ apiKey: 'k', budget, wait: async () => {}, fetch: fetch as typeof globalThis.fetch }),
    };
  };

  it('asks again until the trace is indexed', async () => {
    const { client, paths } = meko(2);
    const one = step();
    expect(await readTraces(client, PACKS, [one])).toBe(0);
    expect(one.recorded?.plan).toEqual(['search', 'read']);
    expect(paths[0]).toBe('/api/v1/datapacks/C/conversations/c/messages/m/decision-trace');
  });

  it('says how many steps stayed without a trace', async () => {
    expect(await readTraces(meko(99).client, PACKS, [step(), step()], 2)).toBe(2);
  });
});
