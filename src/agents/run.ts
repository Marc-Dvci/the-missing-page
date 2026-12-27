/** Six agents take one denied claim from the letter to the appeal, through the memory they share in Meko. */
import type { Archive } from '../core/archive.ts';
import { cardName, cardQuestion, type TopicSummary, writeCard } from '../core/card.ts';
import { EVIDENCE, type EvidenceKind, isEvidenceKind, MEDICINE_KINDS } from '../core/evidence.ts';
import { missingPages, type Suggestion } from '../core/gap.ts';
import { findLeaks, type Leak } from '../core/lesson.ts';
import { type CheckedSentence, checkLetter, type Sentence, type Source } from '../core/letter.ts';
import { quoteIsIn } from '../core/text.ts';
import { topicOf } from '../core/topics.ts';
import { chatJson } from '../llm/client.ts';
import type { Meko, PackName } from '../meko/client.ts';
import { FIND_PAGE, PLAN_SEARCH, READ_PAGE, WRITE_LESSON, WRITE_LETTER } from './prompts.ts';
import { Recorder } from './recorder.ts';
import type { CaseRun, Page, Precedent } from './run-log.ts';

export interface CaseFile {
  id: string;
  pack: 'patient' | 'next-patient';
  person: string;
  age: number;
  request: string;
  plan: string;
  clinic: string;
  /** People and places a shared lesson must never mention. */
  names: string[];
  pages: Omit<Page, 'proves'>[];
  clinicPages: Omit<Page, 'proves'>[];
}

export interface RunOptions {
  meko: Meko;
  packs: Record<PackName, string>;
  archive: Archive;
  summaries: ReadonlyMap<string, TopicSummary>;
  model: string;
  /** The person's answer to "share this lesson?". */
  share: (lesson: string) => Promise<boolean>;
  say?: (line: string) => void;
}

interface PageReading {
  treatment?: string;
  condition?: string;
  proves?: { kind?: unknown; detail?: unknown; quote?: unknown }[];
}

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value);

async function readPage(page: Omit<Page, 'proves'>, model: string): Promise<{ page: Page; reading: PageReading }> {
  const reading = await chatJson<PageReading>({
    model,
    system: READ_PAGE,
    user: `Page "${page.title}" from ${page.from}:\n\n${page.text}`,
    thinking: true,
    maxTokens: 6000,
    accept: isObject,
  });
  const proves = (reading.proves ?? []).flatMap(({ kind, detail, quote }) =>
    isEvidenceKind(kind) && !MEDICINE_KINDS.includes(kind) && typeof quote === 'string' && quoteIsIn(quote, page.text)
      ? [{ kind, detail: String(detail ?? ''), quote }]
      : [],
  );
  const once = proves.filter((item, index) => proves.findIndex((other) => other.kind === item.kind) === index);
  return { page: { ...page, proves: once }, reading };
}

const kindsShown = (pages: readonly Page[]): Set<EvidenceKind> =>
  new Set(pages.flatMap((page) => page.proves.map((item) => item.kind)));

/** Lessons open with these words, so the next agent finds them by asking for the same thing. */
const lessonAbout = (kind: EvidenceKind): string => `Lesson: how to prove ${EVIDENCE[kind].label.toLowerCase()}`;

export async function runCase(file: CaseFile, options: RunOptions): Promise<CaseRun> {
  const { meko, packs, archive, summaries, model } = options;
  const say = options.say ?? (() => {});
  const home = file.pack;
  const log = new Recorder(meko, packs, model);

  // 1. Reader: what does each page prove?
  let pages: Page[] = [];
  let topicId = '';
  await log.step('reader', home, 'What does this file prove?', async (tools) => {
    const read = await Promise.all(file.pages.map((page) => readPage(page, model)));
    pages = read.map((item) => item.page);
    const treatment = read.map((item) => item.reading.treatment ?? '').find((name) => name !== '') ?? file.request;
    topicId = topicOf(archive.map, { treatment, group: '' });
    const facts = pages.flatMap((page) => page.proves.map((item) => ({ ...item, page: page.id })));
    await Promise.all([
      ...pages.map((page) => tools.file(home, `${file.id}-${page.id}.md`, `# ${page.title}\n\n${page.text}`)),
      ...facts.map((fact) =>
        tools.remember(home, `${EVIDENCE[fact.kind].label}: ${fact.detail} (page ${fact.page})`, {
          kind: fact.kind,
          page: fact.page,
        }),
      ),
    ]);
    const shown = [...kindsShown(pages)].map((kind) => EVIDENCE[kind].label.toLowerCase());
    return {
      summary: `${pages.length} pages read. They document: ${shown.join('; ')}.`,
      reasoning:
        'A fact counts only when the page contains the quoted words. Each one is saved as a private memory of this patient.',
      plan: ['read each page', 'keep facts with an exact quote', 'save them in the private file'],
      sources: pages.map((page) => page.id),
    };
  });
  const summary = summaries.get(topicId);
  if (!summary) throw new Error(`no summary for topic ${topicId}`);
  say(`topic ${topicId}, shown ${[...kindsShown(pages)].join(', ')}`);

  // 2. Librarian: what does the shared memory know about this treatment?
  const query = cardQuestion(summary.name);
  const search: CaseRun['search'] = { query, before: 'low', after: null, outcome: null, scores: null };
  await log.step('librarian', 'decisions', `How were appeals for ${summary.name} decided?`, async (tools) => {
    const first = await tools.search('decisions', query);
    search.before = first.quality;
    if (first.quality === 'high') {
      return {
        summary: `The shared memory already covers ${summary.name}. Match quality: high.`,
        reasoning: 'A high match means the card can be used as it is.',
        sources: [cardName(summary)],
      };
    }
    await tools.file('decisions', cardName(summary), writeCard(summary));
    const { rows } = (await tools.call('decisions', 'selflearning_query_log', { band: 'all', last: '1d' })) as {
      rows?: { id: string; query: string }[];
    };
    const weak = rows?.find((row) => row.query === query);
    if (weak) {
      const replay = (await tools.call(
        'decisions',
        'selflearning_verify',
        { log_id: weak.id },
        `replay of: ${query}`,
      )) as {
        outcome?: string;
        before?: { best_score: number | null };
        after?: { band: string; best_score: number | null };
      };
      search.outcome = replay.outcome ?? null;
      search.after = replay.after?.band ?? null;
      search.scores = [replay.before?.best_score ?? 0, replay.after?.best_score ?? 0];
    }
    return {
      summary: `The search came back ${first.quality}. I wrote the card for ${summary.name} from ${summary.won + summary.lost} decisions, added it, and replayed the search: the match went from ${first.quality} to ${search.after ?? 'unknown'}.`,
      reasoning:
        'A weak match means the memory has a gap. Filling it once serves every later patient with the same request.',
      plan: ['search', 'write the missing card from the archive', 'replay the same search'],
      sources: [cardName(summary)],
    };
  });

  // 3. Examiner: which page is missing? Plain counting decides.
  let before: Suggestion[] = [];
  let kind: EvidenceKind = 'tried_failed';
  let precedents: Precedent[] = [];
  let because = '';
  let askWhom = '';
  let helpedBy: CaseRun['helpedBy'] = null;
  let request = '';
  await log.step('examiner', home, 'Which page is missing?', async (tools) => {
    before = missingPages(archive, topicId, kindsShown(pages));
    kind = before[0].kind;
    const facts = summary.kinds.find((item) => item.kind === kind);
    precedents = (facts?.gaps ?? []).map(({ id, year, condition, quote, page }) => ({
      id,
      year,
      condition,
      quote,
      ...(page ? { page } : {}),
    }));
    because = `In ${facts?.lostWithout ?? 0} of the ${summary.lost} lost appeals for ${file.request}, the reviewer said the file did not show this.`;
    askWhom = EVIDENCE[kind].from;
    // Lessons are few and labelled by the page they help to find, so the list is read directly.
    const { promoted_memories: lessons = [] } = (await tools.call(
      'decisions',
      'memory_get_all',
      { promoted: true },
      'Collective Memory',
    )) as {
      promoted_memories?: { data: string }[];
    };
    const opening = `${lessonAbout(kind)}. `;
    const lesson = lessons.find((item) => item.data.startsWith(opening));
    if (lesson) helpedBy = { lesson: lesson.data.slice(opening.length) };
    request = [
      `Please send one document from the chart of ${file.person}: ${EVIDENCE[kind].ask}.`,
      `It is needed for the appeal of ${file.request}.`,
      ...(helpedBy ? [`From an earlier case: ${(helpedBy as { lesson: string }).lesson}`] : []),
    ].join(' ');
    return {
      summary: `Missing: ${EVIDENCE[kind].label.toLowerCase()}. ${because}`,
      reasoning: `Counted over ${summary.won + summary.lost} decisions on this treatment. The file shows ${kindsShown(pages).size} kinds of evidence; of those it lacks, this one was missing most often when patients lost.`,
      plan: [
        'compare the file with won and lost appeals',
        'look for a lesson from earlier patients',
        'ask for one page',
      ],
      sources: precedents.map((item) => item.id),
    };
  });
  say(`missing ${kind}; helped by lesson: ${helpedBy ? 'yes' : 'no'}`);

  // 4. Clinic: finds the page in its own chart. It receives the request and nothing else of the case.
  let added: Page | null = null;
  await log.step('clinic', 'clinic', request, async (tools) => {
    await Promise.all(
      file.clinicPages.map((page) =>
        tools.file('clinic', `${file.id}-${page.id}.md`, `# ${page.title}, file ${page.id}\n\n${page.text}`),
      ),
    );
    const plan = await chatJson<{ searches: unknown[] }>({
      model,
      system: PLAN_SEARCH,
      user: request,
      thinking: true,
      maxTokens: 3000,
      accept: (value) => isObject(value) && Array.isArray((value as { searches?: unknown }).searches),
    });
    const passages = new Set<string>();
    for (const words of plan.searches.slice(0, 3)) {
      const found = await tools.search('clinic', `${file.person}: ${String(words)}`, 4);
      for (const hit of found.hits) passages.add(hit.text);
    }
    const chosen = await chatJson<{ file?: string; why?: string; quote?: string }>({
      model,
      system: FIND_PAGE,
      user: `Request: ${request}\n\nFiles in the chart: ${file.clinicPages.map((page) => `${page.id} (${page.title})`).join(', ')}\n\nPassages:\n${[...passages].join('\n---\n')}`,
      thinking: true,
      maxTokens: 5000,
      accept: isObject,
    });
    const page = file.clinicPages.find((item) => chosen.file?.includes(item.id));
    if (!page) throw new Error(`the clinic found no page for ${kind}: ${JSON.stringify(chosen)}`);
    // The clinic has no reason to see the patient's own file, and cannot.
    await tools.search(home, file.person).catch(() => undefined);
    added = { ...page, proves: [], added: true };
    return {
      summary: `Found in the chart: ${page.title}, from ${page.from}. Sent this page only.`,
      reasoning: String(chosen.why ?? ''),
      plan: ['turn the request into concrete searches', 'search the chart', 'send one page'],
      sources: [page.id],
    };
  });

  // 5. Examiner again: does the page close the gap?
  let after: Suggestion[] = [];
  await log.step('examiner', home, 'Does the new page close the gap?', async (tools) => {
    const { page } = await readPage(added as unknown as Page, model);
    pages = [...pages, { ...page, added: true }];
    await Promise.all([
      tools.file(home, `${file.id}-${page.id}.md`, `# ${page.title}\n\n${page.text}`),
      ...page.proves.map((fact) =>
        tools.remember(home, `${EVIDENCE[fact.kind].label}: ${fact.detail} (page ${page.id})`, {
          kind: fact.kind,
          page: page.id,
        }),
      ),
    ]);
    after = missingPages(archive, topicId, kindsShown(pages));
    const closed = kindsShown(pages).has(kind);
    if (!closed) throw new Error(`${page.id} does not prove ${kind}: ${JSON.stringify(page.proves)}`);
    return {
      summary: `Yes. ${page.title} documents it: "${page.proves.find((item) => item.kind === kind)?.quote}". The file is ready.`,
      reasoning: 'The new page was read by the same rules as the others, and the count was made again.',
      sources: [page.id],
    };
  });

  // 6. Writer: drafts the letter. Sentences without a matching source are refused.
  const sources: Source[] = [
    ...pages.map((page) => ({ id: page.id, text: `${page.title} ${page.from} ${page.stamp} ${page.text}` })),
    ...precedents
      .slice(0, 3)
      .map((item) => ({ id: item.id, text: `${item.year} ${item.condition}. The reviewer wrote: ${item.quote}` })),
  ];
  let letter: CheckedSentence[] = [];
  const refused: CheckedSentence[] = [];
  let packetHash: string | null = null;
  await log.step('writer', home, 'Write the appeal', async (tools) => {
    const listed = sources.map((source) => `[${source.id}]\n${source.text}`).join('\n\n');
    let feedback = '';
    for (let round = 0; round < 3; round += 1) {
      const draft = await chatJson<{ sentences?: Sentence[] }>({
        model,
        system: WRITE_LETTER,
        user: `Patient: ${file.person}. Plan: ${file.plan}. Treatment: ${file.request}. The page that was missing before: ${(added as unknown as Page).id}.\n\nSources:\n${listed}${feedback}`,
        thinking: true,
        maxTokens: 7000,
        accept: (value) => isObject(value) && Array.isArray((value as { sentences?: unknown }).sentences),
      });
      const checked = checkLetter(
        (draft.sentences ?? []).map((item) => ({ text: String(item.text), sources: (item.sources ?? []).map(String) })),
        sources,
      );
      letter = checked.filter((item) => item.ok);
      const bad = checked.filter((item) => !item.ok);
      refused.push(...bad);
      if (bad.length === 0) break;
      feedback = `\n\nYour last draft had sentences that were refused:\n${bad.map((item) => `- "${item.text}": ${item.problem}`).join('\n')}\nWrite the whole letter again.`;
    }
    const packet = [
      `# Appeal: ${file.request} for ${file.person}`,
      '',
      ...letter.map((item) => `${item.text} [${item.sources.join(', ')}]`),
      '',
      '## Pages attached',
      ...pages.map((page) => `- ${page.id}: ${page.title}, ${page.from}${page.added ? ' (was missing)' : ''}`),
    ].join('\n');
    const stored = await tools.call(home, 'artifact_put', {
      filename: `appeal-${file.id}.md`,
      content_type: 'text/markdown',
      content_base64: btoa(String.fromCharCode(...new TextEncoder().encode(packet))),
    });
    packetHash = String(stored.content_hash ?? '');
    return {
      summary: `${letter.length} sentences, each with its source. ${refused.length} refused on the way. ${pages.length} pages attached.`,
      reasoning: 'Every sentence names a page or a decision, and every number in it exists in that source.',
      plan: ['draft', 'check each sentence', 'store the packet'],
      sources: [...new Set(letter.flatMap((item) => item.sources))],
    };
  });

  // 7. Learner: what can the next patient use? Nothing personal leaves, and only the person can share it.
  const drafts: { text: string; leaks: Leak[] }[] = [];
  let text = '';
  let shared = false;
  let memoryId: string | null = null;
  await log.step('learner', 'decisions', 'What can the next patient learn from this?', async (tools) => {
    let feedback = '';
    for (let round = 0; round < 3 && text === ''; round += 1) {
      const { lesson } = await chatJson<{ lesson?: string }>({
        model,
        system: WRITE_LESSON,
        user: `The document that was missing: ${EVIDENCE[kind].label}.\nWhere it was found: ${(added as unknown as Page).title}, from ${(added as unknown as Page).from}, kept in the clinic's chart.\nWhat it shows:\n${(added as unknown as Page).text}${feedback}`,
        thinking: true,
        maxTokens: 4000,
        accept: isObject,
      });
      const draft = String(lesson ?? '').trim();
      const leaks = findLeaks(draft, file.names);
      drafts.push({ text: draft, leaks });
      if (leaks.length === 0 && draft !== '') text = draft;
      else
        feedback = `\n\nYour last version was refused because it contains: ${leaks.map((leak) => leak.text).join(', ')}.`;
    }
    if (text === '')
      return {
        summary: 'No lesson could be written without personal details, so none was kept.',
        reasoning: 'The privacy rule refused every draft.',
      };
    if (helpedBy)
      return {
        summary: 'An earlier lesson already covered this case, so nothing new was added.',
        reasoning: 'The memory should grow in value, not in size.',
      };
    memoryId = await tools.remember('decisions', `${lessonAbout(kind)}. ${text}`, { kind, from: 'an earlier patient' });
    shared = await options.share(text);
    if (shared) await tools.call('decisions', 'memory_promote', { memory_ids: [memoryId] }, text);
    return {
      summary: shared ? `Shared with every patient: ${text}` : `Kept private: ${text}`,
      reasoning: 'Names, dates and numbers are refused by rule. The patient decides whether the rest is shared.',
      plan: ['write one lesson', 'remove anything personal', 'ask the patient'],
    };
  });

  return {
    id: file.id,
    person: file.person,
    age: file.age,
    request: file.request,
    topic: topicId,
    topicName: summary.name,
    plan: file.plan,
    clinic: file.clinic,
    ranAt: new Date().toISOString(),
    model,
    pages,
    before,
    after,
    gap: { kind, ask: EVIDENCE[kind].ask, askWhom, because, precedents },
    request_: { to: file.clinic, text: request },
    search,
    helpedBy,
    letter,
    refused,
    lesson: { drafts, text, shared, memoryId },
    refusals: log.refusals,
    packetHash,
    steps: log.steps,
  };
}
