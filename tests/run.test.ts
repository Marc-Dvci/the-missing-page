/** One patient's whole case. Only the network is replaced: Meko by a small working memory, the model by a few rules. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { storedLesson } from '../src/agents/lessons.ts';
import { CHECK_LETTER, READ_PAGE, SEARCH_CHART, WRITE_LESSON, WRITE_LETTER } from '../src/agents/prompts.ts';
import { type CaseFile, chartPage, runCase } from '../src/agents/run.ts';
import { buildArchive } from '../src/core/archive.ts';
import { cardTitle, groupByTopic, summarise, writeCard } from '../src/core/card.ts';
import type { PackName } from '../src/meko/client.ts';
import { decision, ledgerOf, many } from './helpers.ts';
import { type MekoScript, MekoStandIn, modelAnswer } from './stand-in.ts';

const decisions = [
  ...many(20, () => decision('won', { present: ['tried_failed', 'lab'] })),
  ...many(20, () => decision('lost', { present: ['lab'], missing: ['tried_failed'] })),
];
const archive = buildArchive(decisions);
const { ledger } = await ledgerOf(decisions, archive);
const summaries = new Map(
  [...groupByTopic(archive, decisions)].map(([id, list]) => [id, summarise(archive, id, list)]),
);
const repatha = [...summaries.values()].find((summary) => summary.parent) ?? expect.fail('no treatment');
const PACKS: Record<PackName, string> = { decisions: 'D', patient: 'P', clinic: 'C' };

const FILE: CaseFile = {
  id: 'ruth',
  person: 'Ruth Alvarez',
  age: 61,
  request: 'Repatha',
  plan: 'Westmere Health Plan',
  clinic: 'Harbor Street Cardiology',
  names: ['Ruth Alvarez', 'Alder Pharmacy'],
  pages: [
    { id: 'denial', title: 'Denial letter', from: 'Westmere', stamp: 'DEC 08', text: 'We denied Repatha.' },
    { id: 'blood', title: 'Blood test', from: 'Clinic', stamp: 'OCT 28', text: 'LDL cholesterol 128 mg/dL, high.' },
  ],
  clinicPages: [
    { id: 'billing', title: 'Billing sheet', from: 'Clinic', stamp: 'NOV 03', text: 'Copay received, no treatment.' },
    {
      id: 'fills',
      title: 'Fill history',
      from: 'Alder Pharmacy',
      stamp: 'JUN 24',
      text: 'Ezetimibe treatment stopped after 16 weeks, target not reached.',
    },
  ],
};

const LDL = { text: 'My LDL was 128 mg/dL.', sources: ['blood'], words: ['LDL cholesterol 128 mg/dL'] };

interface Script extends MekoScript {
  lessons?: string[];
  drafts?: { lesson?: string; same?: number }[];
  letters?: unknown[][];
  /** Sentences the second reader refuses. */
  doubted?: string[];
  /** Whether the shared memory already holds this treatment's card. */
  known?: boolean;
  examined?: { kind: string; document?: string; term?: string }[];
  denial?: string;
}

const model =
  (script: Script) =>
  (system: string, user: string): unknown => {
    if (system === READ_PAGE) {
      if (user.includes('Denial'))
        return {
          treatment: 'evolocumab [repatha]',
          condition: 'high cholesterol',
          asks: script.denial ? [{ kind: 'severity', quote: 'send a severity score' }] : [],
        };
      if (user.includes('LDL'))
        return { proves: [{ kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol 128 mg/dL' }] };
      return {
        proves: [{ kind: 'tried_failed', detail: 'ezetimibe', quote: 'Ezetimibe treatment stopped after 16 weeks' }],
      };
    }
    if (system === SEARCH_CHART)
      return user.includes('Ezetimibe')
        ? { file: 'fills', why: 'It shows the drug.' }
        : { search: 'treatment history' };
    if (system === WRITE_LETTER) return { sentences: script.letters?.shift() ?? [LDL] };
    if (system === CHECK_LETTER) {
      const sentences = user.split('Sentences:\n')[1].split('\n');
      return {
        sentences: sentences.map((text, index) => {
          const doubted = script.doubted?.some((part) => text.includes(part)) ?? false;
          return { n: index + 1, ok: !doubted, problem: doubted ? 'the page says something else' : '' };
        }),
      };
    }
    if (system === WRITE_LESSON) return script.drafts?.shift() ?? { lesson: 'A pharmacy record proves it.' };
    if (system.includes('You decide which document'))
      return {
        ranked: script.examined ?? [
          {
            kind: 'tried_failed',
            document: 'the ezetimibe record.',
            term: 'documentation of tried_failed',
            why: 'It is asked.',
          },
        ],
      };
    throw new Error(`unexpected prompt: ${system.slice(0, 60)}`);
  };

function open(script: Script = {}, file = FILE) {
  const meko = new MekoStandIn(script);
  if (script.known) meko.shelf('D').documents.set(`${repatha.id}.md`, writeCard(repatha));
  for (const lesson of script.lessons ?? []) meko.promote('D', storedLesson('tried_failed', lesson));
  for (const page of file.clinicPages) meko.shelf('C').documents.set(`${page.id}.md`, chartPage(page));
  vi.stubGlobal('fetch', async (_: string, init?: RequestInit) => modelAnswer(init, model(script)));
  const run = (share = true) =>
    runCase(file, {
      meko: meko.client(),
      packs: PACKS,
      archive,
      ledger,
      summaries,
      model: 'test-model',
      share: async () => share,
    });
  return { meko, run };
}

const named = (meko: MekoStandIn, name: string) => meko.calls.filter((call) => call.name === name);

beforeEach(() => {
  vi.stubEnv('MODEL_API_KEY', 'k');
  vi.stubEnv('MODEL_BASE_URL', 'https://model.example/v1');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('a whole case', () => {
  it('names the document, gets it from the clinic and closes the gap', async () => {
    const result = await open().run();
    expect(result.gap).toMatchObject({
      kind: 'tried_failed',
      document: 'the ezetimibe record',
      lost: 20,
      lostWithout: 20,
    });
    expect(result.pages.at(-1)).toMatchObject({ id: 'fills', added: true, proves: [{ kind: 'tried_failed' }] });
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

  it('puts what the plan’s own letter asks for before what is counted', async () => {
    const pages = [{ ...FILE.pages[0], text: 'We denied Repatha. Please send a severity score.' }, FILE.pages[1]];
    const file = { ...FILE, pages };
    await expect(open({ denial: 'score' }, file).run()).rejects.toThrow('does not prove severity');
  });

  it('works from what Meko holds: without the stored facts, nothing is known about the file', async () => {
    const { meko, run } = open();
    const result = await run();
    const stored = meko.shelf('P').memories.map((memory) => memory.data);
    expect(stored).toHaveLength(2);
    expect(stored[0]).toContain('“LDL cholesterol 128 mg/dL” Page blood.');
    expect(result.pages[1].proves).toEqual([
      { kind: 'lab', detail: 'LDL 128', quote: 'LDL cholesterol 128 mg/dL', page: 'blood' },
    ]);
    expect(named(meko, 'artifact_get')).toHaveLength(3);
  });

  it('counts in SQL how many reviewers named the document, and says nothing when none did', async () => {
    expect((await open().run()).gap).toMatchObject({ term: 'documentation of tried_failed', named: 20 });
    const unheard = [{ kind: 'tried_failed', document: 'the moon dust record', term: 'moon dust' }];
    expect((await open({ examined: unheard }).run()).gap).toMatchObject({ term: '', named: 0 });
  });

  it('keeps the name most reviewers used when the Examiner gives several', async () => {
    const several = [{ kind: 'tried_failed', document: 'both records', term: 'moon dust and submitted' }];
    expect((await open({ examined: several }).run()).gap).toMatchObject({ term: 'submitted', named: 20 });
    const wordy = [{ kind: 'tried_failed', document: 'it', term: 'submitted trial' }];
    expect((await open({ examined: wordy }).run()).gap).toMatchObject({ term: 'submitted', named: 20 });
  });

  it('falls back to the count when the Examiner names something else entirely', async () => {
    const { gap } = await open({ examined: [{ kind: 'nonsense' }] }).run();
    expect(gap).toMatchObject({ kind: 'tried_failed', document: expect.stringContaining('each treatment tried') });
  });

  it('stores the SQL behind every count in the decision trace', async () => {
    const { meko, run } = open();
    await run();
    const turn = named(meko, 'conversation_add_message').find(
      (call) => call.args.input === 'Which document is missing?',
    );
    const { sql } = JSON.parse(String(turn?.args.metadata)) as { sql: { purpose: string; text: string }[] };
    expect(sql.map((item) => item.purpose)).toEqual([
      'count what lost files lacked',
      'count the reviewers who named “documentation of tried_failed”',
      'find lost files with the same hole',
      'find won files that had the page',
    ]);
    expect(sql[0].text).toContain('FROM finding');
  });

  it('keeps the clinic out of the patient’s file', async () => {
    const { meko, run } = open();
    expect((await run()).refusals).toEqual([{ agent: 'clinic', pack: 'patient' }]);
    const packs = new Set(
      meko.calls.filter((call) => call.args.agent_id === 'clinic').map((call) => call.args.datapack_id),
    );
    expect([...packs]).toEqual(['C']);
  });

  it('never writes the patient’s name into the shared datapack', async () => {
    const { meko, run } = open();
    await run();
    const shared = meko.calls.filter((call) => call.args.datapack_id === 'D').map((call) => JSON.stringify(call.args));
    expect(shared.length).toBeGreaterThan(5);
    for (const text of shared) expect(text).not.toMatch(/Ruth|Alvarez|Westmere/);
  });
});

describe('the shared memory', () => {
  it('fills its gap and replays the same search', async () => {
    const { meko, run } = open();
    const { recall } = await run();
    expect(recall).toMatchObject({ known: false, learned: { after: 'high', outcome: 'improved' } });
    expect(recall.learned?.scores[1]).toBeGreaterThan(recall.learned?.scores[0] ?? 1);
    expect(recall.card).toContain(cardTitle(repatha.name));
    expect(meko.shelf('D').documents.get(`${repatha.id}.md`)).toBe(writeCard(repatha));
  });

  it('asks in the words of the letter', async () => {
    expect((await open().run()).recall.query).toBe(
      'A health plan refused evolocumab [repatha] for high cholesterol. What did the files that lost their appeal not show?',
    );
  });

  it('writes no card when it already knows the treatment', async () => {
    const { meko, run } = open({ known: true });
    expect((await run()).recall).toMatchObject({ known: true });
    expect(named(meko, 'selflearning_verify')).toHaveLength(0);
  });

  it('is not fooled by another treatment’s card', async () => {
    const { meko, run } = open();
    meko.shelf('D').documents.set('other.md', writeCard({ ...repatha, id: 'other', name: `${repatha.name} plus` }));
    expect((await run()).recall.known).toBe(false);
  });

  it('replays the search itself when Meko keeps no more replays', async () => {
    const { recall } = await open({ full: true }).run();
    expect(recall.learned).toMatchObject({ outcome: 'improved', after: 'high' });
    expect(recall.card).toContain(cardTitle(repatha.name));
  });

  it('waits for the search log, and never replays an older search', async () => {
    const { meko, run } = open({ lag: 3 });
    await run();
    expect(named(meko, 'selflearning_verify')[0].args.log_id).toBe('log-0');
  });
});

describe('the letter', () => {
  it('sends back a number its source does not have, and keeps only what passes', async () => {
    const wrong = { ...LDL, text: 'My LDL was 190 mg/dL.' };
    const result = await open({ letters: [[LDL, wrong], [LDL]] }).run();
    expect(result.refused.map((item) => item.problem)).toEqual(['number not in the source: 190']);
    expect(result.letter).toHaveLength(1);
  });

  it('sends back what the second reader doubts', async () => {
    const wrong = { ...LDL, text: 'My LDL is perfectly normal.' };
    const result = await open({ letters: [[LDL, wrong], [LDL]], doubted: ['perfectly'] }).run();
    expect(result.refused).toMatchObject([{ text: wrong.text, problem: 'the page says something else' }]);
    expect(result.letter.map((item) => item.text)).toEqual([LDL.text]);
  });
});

describe('the lesson', () => {
  it('is shared only after the patient says yes', async () => {
    const { meko, run } = open();
    expect((await run(false)).lesson.shared).toBe(false);
    expect(named(meko, 'memory_promote')).toHaveLength(0);
  });

  it('is refused while it names someone, then written again', async () => {
    const drafts = [{ lesson: 'Ask Alder for the record.' }, { lesson: 'Ask the pharmacy for the record.' }];
    const { meko, run } = open({ drafts });
    const { lesson } = await run();
    expect(lesson.drafts[0].leaks).toEqual([{ what: 'name', text: 'Alder' }]);
    expect(lesson).toMatchObject({ text: 'Ask the pharmacy for the record.', shared: true });
    expect(meko.shelf('D').memories.filter((memory) => memory.promoted)).toHaveLength(1);
  });

  it('is dropped when every draft gives someone away', async () => {
    const { meko, run } = open({
      drafts: [{ lesson: 'Ask Alder.' }, { lesson: 'Alder has it.' }, { lesson: 'Go to Alder.' }],
    });
    expect((await run()).lesson).toMatchObject({ text: '', shared: false });
    expect(named(meko, 'memory_promote')).toHaveLength(0);
  });

  it('from an earlier patient reaches the next clinic with the request', async () => {
    const { run } = open({ lessons: ['Ask the pharmacy.'] });
    const result = await run();
    expect(result.helpedBy).toMatchObject([{ kind: 'tried_failed', text: 'Ask the pharmacy.', confirmed: 0 }]);
  });

  it('is confirmed, not repeated, when it helped again', async () => {
    const { meko, run } = open({ lessons: ['Ask the pharmacy.'], drafts: [{ lesson: '', same: 1 }] });
    const { lesson } = await run();
    expect(lesson).toMatchObject({ text: '', shared: true, confirms: { text: 'Ask the pharmacy.' } });
    const shared = meko.shelf('D').memories.filter((memory) => memory.promoted);
    expect(shared.at(-1)?.data).toBe(`Confirmed by another patient: lesson ${shared[0].id}`);
  });
});
