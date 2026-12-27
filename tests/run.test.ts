/** One patient's whole case. Only the network is replaced: Meko and the model answer from small rules below. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIND_PAGE, PLAN_SEARCH, READ_PAGE, WRITE_LESSON, WRITE_LETTER } from '../src/agents/prompts.ts';
import { type CaseFile, runCase } from '../src/agents/run.ts';
import { buildArchive } from '../src/core/archive.ts';
import { cardQuestion, groupByTopic, summarise } from '../src/core/card.ts';
import { Budget, Meko, type PackName } from '../src/meko/client.ts';
import { decision, ledgerOf, many } from './helpers.ts';

const decisions = [
  ...many(20, () => decision('won', { present: ['tried_failed', 'lab'] })),
  ...many(20, () => decision('lost', { present: ['lab'], missing: ['tried_failed'] })),
];
const archive = buildArchive(decisions);
const { ledger } = await ledgerOf(decisions, archive);
const summaries = new Map(
  [...groupByTopic(archive, decisions)].map(([id, list]) => [id, summarise(archive, id, list)]),
);
const PACKS: Record<PackName, string> = { decisions: 'D', patient: 'P', 'next-patient': 'N', clinic: 'C' };

const FILE: CaseFile = {
  id: 'ruth',
  pack: 'patient',
  person: 'Ruth Alvarez',
  age: 61,
  request: 'Repatha',
  plan: 'Westmere Health Plan',
  clinic: 'Harbor Street Cardiology',
  names: ['Ruth Alvarez', 'Alder Pharmacy'],
  pages: [
    { id: 'denial', title: 'Denial letter', from: 'Westmere', stamp: 'DEC 08', text: 'We denied Repatha.' },
    { id: 'lab', title: 'Blood test', from: 'Clinic', stamp: 'OCT 28', text: 'LDL cholesterol 128 mg/dL, high.' },
  ],
  clinicPages: [
    { id: 'billing', title: 'Billing sheet', from: 'Clinic', stamp: 'NOV 03', text: 'Copay received.' },
    {
      id: 'fills',
      title: 'Fill history',
      from: 'Alder Pharmacy',
      stamp: 'JUN 24',
      text: 'Ezetimibe stopped after 16 weeks, target not reached.',
    },
  ],
};

interface Script {
  lessons?: string[];
  drafts?: string[];
  letter?: unknown[];
  quality?: string[];
  /** Whether the shared memory holds the card of this treatment. */
  known?: boolean;
  /** How many looks at the search log come back without the new search. */
  lag?: number;
}

/** Stands in for the two services this project does not own. */
function network({
  lessons = [],
  drafts = ['A pharmacy record proves an earlier treatment.'],
  letter,
  quality = ['low'],
  known = true,
  lag = 0,
}: Script) {
  const tools: { name: string; args: Record<string, unknown> }[] = [];
  const letters = [...(letter ?? [[{ text: 'My LDL was 128 mg/dL.', sources: ['lab'] }]])];
  const lessonDrafts = [...drafts];
  const grades = [...quality];
  const model = (system: string, user: string): unknown => {
    if (system === READ_PAGE) {
      if (user.includes('Denial')) return { treatment: 'evolocumab [repatha]', proves: [] };
      if (user.includes('LDL'))
        return { proves: [{ kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol 128 mg/dL' }] };
      return { proves: [{ kind: 'tried_failed', detail: 'ezetimibe', quote: 'Ezetimibe stopped after 16 weeks' }] };
    }
    if (system === PLAN_SEARCH) return { searches: ['fill history'] };
    if (system === FIND_PAGE) return { file: 'fills', why: 'It shows the drug and the dates.' };
    if (system === WRITE_LETTER) return { sentences: letters.shift() ?? [] };
    if (system === WRITE_LESSON) return { lesson: lessonDrafts.shift() ?? '' };
    throw new Error('unexpected prompt');
  };
  const meko = (name: string, args: Record<string, unknown>): unknown => {
    tools.push({ name, args });
    if (name === 'conversation_create') return { id: `conversation-${tools.length}` };
    if (name === 'conversation_add_message') return { message_id: `message-${tools.length}` };
    if (name === 'context_search')
      return {
        match_quality: grades.shift() ?? 'high',
        results: { knowledge_base: [{ chunk_text: known ? `# ${args.query}` : 'another card' }] },
      };
    if (name === 'selflearning_query_log') {
      const asked = tools.filter((tool) => tool.name === 'selflearning_query_log').length;
      const query = tools.find((tool) => tool.name === 'context_search')?.args.query;
      const row = (id: string, at: number) => ({ id, query, searched_at: new Date(at).toISOString() });
      // The log lags behind, and already holds the same words from an hour ago.
      return { rows: [...(asked > lag ? [row('log-now', Date.now())] : []), row('log-old', Date.now() - 3_600_000)] };
    }
    if (name === 'selflearning_verify')
      return { outcome: 'improved', before: { best_score: 0.2 }, after: { band: 'high', best_score: 0.9 } };
    if (name === 'memory_get_all') return { promoted_memories: lessons.map((data) => ({ data })) };
    if (name === 'memory_add') return { results: [{ id: 'memory-1' }] };
    if (name === 'artifact_put') return { content_hash: 'abc' };
    return { ok: true };
  };
  const send = async (url: string | URL | Request, init?: RequestInit) => {
    const address = String(url);
    if (address.includes('/chat/completions')) {
      const { messages } = JSON.parse(String(init?.body));
      const content = JSON.stringify(model(messages[0].content, messages[1].content));
      return Response.json({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
    }
    if (address.endsWith('/mcp')) {
      const { params } = JSON.parse(String(init?.body));
      return Response.json({
        result: { content: [{ type: 'text', text: JSON.stringify(meko(params.name, params.arguments)) }] },
      });
    }
    if (address.includes('upload-url'))
      return Response.json({ data: { url: 'https://store.example', key: 'k', already_uploaded: true } });
    if (address.includes('document-status')) return Response.json({ data: { state: 'completed' } });
    throw new Error(`unexpected address ${address}`);
  };
  vi.stubGlobal('fetch', send);
  return tools;
}

const run = (share = true, file = FILE) =>
  runCase(file, {
    meko: new Meko({
      apiKey: 'k',
      wait: async () => {},
      budget: new Budget({ turns: 99, memoryAdds: 99, contextSearches: 99, memorySearches: 9, knowledgeSearches: 9 }),
    }),
    packs: PACKS,
    archive,
    ledger,
    summaries,
    model: 'test-model',
    share: async () => share,
  });

beforeEach(() => {
  vi.stubEnv('MODEL_API_KEY', 'k');
  vi.stubEnv('MODEL_BASE_URL', 'https://model.example/v1');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a whole case', () => {
  it('finds the missing page, gets it from the clinic and closes the gap', async () => {
    network({});
    const result = await run();
    expect(result.gap.kind).toBe('tried_failed');
    expect(result.pages.at(-1)).toMatchObject({ id: 'fills', added: true });
    expect(result.after.map((item) => item.kind)).not.toContain('tried_failed');
    expect(result.steps.map((step) => step.agent)).toEqual([
      'reader',
      'librarian',
      'examiner',
      'clinic',
      'examiner',
      'writer',
      'learner',
    ]);
  });

  it('fills a gap in the shared memory and replays the same search', async () => {
    const tools = network({ quality: ['low'] });
    const { search } = await run();
    expect(search).toMatchObject({ before: 'low', after: 'high', outcome: 'improved', scores: [0.2, 0.9] });
    expect(tools.filter((tool) => tool.name === 'selflearning_verify')).toHaveLength(1);
  });

  it('waits for the search log, and never replays an older search', async () => {
    const tools = network({ lag: 3 });
    await run();
    expect(tools.find((tool) => tool.name === 'selflearning_verify')?.args.log_id).toBe('log-now');
  });

  it('is not fooled by a strong match on another treatment’s card', async () => {
    const tools = network({ quality: ['high'], known: false });
    await run();
    expect(tools.some((tool) => tool.name === 'selflearning_verify')).toBe(true);
  });

  it('stores the SQL behind every count in the decision trace', async () => {
    const tools = network({});
    const result = await run();
    const turn = tools.find(
      (tool) => tool.name === 'conversation_add_message' && tool.args.input === 'Which page is missing?',
    );
    const { sql } = JSON.parse(String(turn?.args.metadata)) as { sql: { purpose: string; text: string }[] };
    expect(sql.map((item) => item.purpose)).toEqual([
      'count what lost files lacked',
      'find lost files with the same hole',
      'find won files that had the page',
    ]);
    expect(sql[0].text).toContain('FROM finding');
    expect(result.gap).toMatchObject({ lost: 20, lostWithout: 20 });
  });

  it('shows one file that lost without the page and one that won with it', async () => {
    network({});
    const { gap } = await run();
    expect(gap.lostLikeThis[0].quote).toMatch(/no documentation of tried_failed/);
    expect(gap.wonLikeThis[0]).toMatchObject({ won: true });
  });

  it('writes no card when the memory already knows the treatment', async () => {
    const tools = network({ quality: ['high'] });
    expect((await run()).search).toEqual({ before: 'high', query: cardQuestion('Evolocumab (Repatha)') });
    expect(tools.some((tool) => tool.name === 'selflearning_verify')).toBe(false);
  });

  it('keeps the clinic out of the patient’s file', async () => {
    const tools = network({});
    const result = await run();
    expect(result.refusals).toEqual([{ agent: 'clinic', pack: 'patient' }]);
    const packs = new Set(tools.filter((tool) => tool.args.agent_id === 'clinic').map((tool) => tool.args.datapack_id));
    expect([...packs]).toEqual(['C']);
  });

  it('never writes the patient’s name into the shared datapack', async () => {
    const tools = network({});
    await run();
    const shared = tools.filter((tool) => tool.args.datapack_id === 'D').map((tool) => JSON.stringify(tool.args));
    expect(shared.length).toBeGreaterThan(5);
    for (const text of shared) expect(text).not.toMatch(/Ruth|Alvarez|Westmere/);
  });

  it('sends back sentences without a source, and keeps only what passes', async () => {
    network({
      letter: [
        [
          { text: 'My LDL was 128 mg/dL.', sources: ['lab'] },
          { text: 'My LDL was 190 mg/dL.', sources: ['lab'] },
        ],
        [{ text: 'My LDL was 128 mg/dL.', sources: ['lab'] }],
      ],
    });
    const result = await run();
    expect(result.refused.map((item) => item.problem)).toEqual(['number not in the source: 190']);
    expect(result.letter).toHaveLength(1);
  });
});

describe('the lesson', () => {
  it('is shared only after the patient says yes', async () => {
    const tools = network({});
    const result = await run(false);
    expect(result.lesson.shared).toBe(false);
    expect(tools.some((tool) => tool.name === 'memory_promote')).toBe(false);
  });

  it('is refused while it names someone, then written again', async () => {
    const tools = network({ drafts: ['Ask Alder for the record.', 'Ask the pharmacy for the record.'] });
    const { lesson } = await run();
    expect(lesson.drafts[0].leaks).toEqual([{ what: 'name', text: 'Alder' }]);
    expect(lesson).toMatchObject({ text: 'Ask the pharmacy for the record.', shared: true });
    expect(tools.filter((tool) => tool.name === 'memory_promote')).toHaveLength(1);
  });

  it('is dropped when every draft gives someone away', async () => {
    const tools = network({ drafts: ['Ask Alder.', 'Alder has it.', 'Go to Alder.'] });
    expect((await run()).lesson).toMatchObject({ text: '', shared: false });
    expect(tools.some((tool) => tool.name === 'memory_promote')).toBe(false);
  });

  it('from an earlier patient reaches the next clinic’s request', async () => {
    network({ lessons: ['Lesson: how to prove treatments already tried, and how they failed. Ask the pharmacy.'] });
    const result = await run(true, { ...FILE, id: 'daniel', pack: 'next-patient' });
    expect(result.helpedBy).toEqual({ lesson: 'Ask the pharmacy.' });
    expect(result.request_.text).toContain('From an earlier case: Ask the pharmacy.');
  });
});
