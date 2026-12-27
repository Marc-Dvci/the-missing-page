/**
 * Six agents take one denied claim from the letter to the appeal. They hand each other nothing directly: what one
 * writes in Meko is what the next one reads.
 */
import type { Archive } from '../core/archive.ts';
import { cardName, memoryQuestion, type TopicSummary } from '../core/card.ts';
import { EVIDENCE, type EvidenceKind, isEvidenceKind, MEDICINE_KINDS } from '../core/evidence.ts';
import type { CheckedSentence, Source } from '../core/letter.ts';
import { quoteIsIn } from '../core/text.ts';
import { topicOf } from '../core/topics.ts';
import type { Ledger, Ranked } from '../db/ledger.ts';
import { chatJson } from '../llm/client.ts';
import type { Meko, PackName } from '../meko/client.ts';
import { huntPage, type Search } from './clinic.ts';
import { decide } from './decide.ts';
import { type Fact, readAsks, readFacts, storedAsk, storedFact } from './facts.ts';
import { type Recall, recall } from './learn.ts';
import {
  draftLesson,
  type LessonDraft,
  readLessons,
  type SharedLesson,
  storedConfirmation,
  storedLesson,
} from './lessons.ts';
import { decisionSource, writeLetter } from './letter.ts';
import { READ_PAGE } from './prompts.ts';
import { type AgentTools, Recorder } from './recorder.ts';
import type { CaseRun, Page, Precedent } from './run-log.ts';

export interface CaseFile {
  id: string;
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
  /** The archive in YugabyteDB, for every count. */
  ledger: Ledger;
  summaries: { get(id: string): TopicSummary | undefined };
  model: string;
  /** The person's answer to "share this lesson?". */
  share: (lesson: string) => Promise<boolean>;
  say?: (line: string) => void;
}

interface PageReading {
  treatment?: string;
  condition?: string;
  proves?: { kind?: unknown; detail?: unknown; quote?: unknown }[];
  asks?: { kind?: unknown; quote?: unknown }[];
}

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value);
const listed = (kinds: Iterable<EvidenceKind>): string =>
  [...new Set(kinds)].map((kind) => EVIDENCE[kind].label.toLowerCase()).join('; ');

async function readPage(page: Omit<Page, 'proves'>, model: string) {
  const reading = await chatJson<PageReading>({
    model,
    system: READ_PAGE,
    user: `Page "${page.title}" from ${page.from}:\n\n${page.text}`,
    thinking: true,
    maxTokens: 6000,
    accept: isObject,
  });
  const quoted = (items: { kind?: unknown; detail?: unknown; quote?: unknown }[] = []): Fact[] => {
    const facts = items.flatMap(({ kind, detail, quote }) =>
      isEvidenceKind(kind) && !MEDICINE_KINDS.includes(kind) && typeof quote === 'string' && quoteIsIn(quote, page.text)
        ? [{ kind, detail: String(detail ?? ''), quote, page: page.id }]
        : [],
    );
    return facts.filter((fact, index) => facts.findIndex((other) => other.kind === fact.kind) === index);
  };
  return { facts: quoted(reading.proves), asks: quoted(reading.asks), reading };
}

/** Saves what a page says, and waits until the memory gives it all back. */
async function saveFacts(tools: AgentTools, facts: readonly Fact[], asks: readonly Fact[]): Promise<void> {
  await Promise.all([
    ...facts.map((fact) => tools.remember('patient', storedFact(fact), { kind: fact.kind, page: fact.page })),
    ...asks.map((ask) => tools.remember('patient', storedAsk(ask), { kind: ask.kind, page: ask.page })),
  ]);
}

export async function runCase(file: CaseFile, options: RunOptions): Promise<CaseRun> {
  const { meko, packs, archive, ledger, summaries, model } = options;
  const say = options.say ?? (() => {});
  const log = new Recorder(meko, packs, model);
  /** Where Meko keeps each page: the hash brings the exact page back. */
  const hashes = new Map<string, string>();
  const titles = new Map([...file.pages, ...file.clinicPages].map((page) => [page.id, page]));

  // 1. Reader: what does each page prove, and what does the plan itself ask for?
  let topicId = '';
  let treatment = '';
  let condition = '';
  await log.step('reader', 'patient', 'What does this file prove?', async (tools) => {
    const read = await Promise.all(file.pages.map((page) => readPage(page, model)));
    treatment = read.map((item) => item.reading.treatment ?? '').find((name) => name !== '') ?? file.request;
    condition = read.map((item) => item.reading.condition ?? '').find((name) => name !== '') ?? '';
    topicId = topicOf(archive.map, { treatment, group: '' });
    const kept = await Promise.all(file.pages.map((page) => tools.keep('patient', `${page.id}.md`, page.text)));
    file.pages.forEach((page, index) => {
      hashes.set(page.id, kept[index]);
    });
    const facts = read.flatMap((item) => item.facts);
    const asks = read.flatMap((item) => item.asks);
    await saveFacts(tools, facts, asks);
    return {
      summary: `${file.pages.length} pages read, ${facts.length} facts saved. They document: ${listed(facts.map((fact) => fact.kind))}. The denial letter ${asks.length > 0 ? `asks for ${listed(asks.map((ask) => ask.kind))}` : 'names nothing that is missing'}.`,
      reasoning:
        'A fact counts only when the page contains the quoted words. Each one is saved as a private memory of this patient.',
      plan: ['read each page', 'keep facts with an exact quote', 'save them in the private file'],
      sources: file.pages.map((page) => page.id),
    };
  });
  const summary = summaries.get(topicId);
  if (!summary) throw new Error(`no summary for topic ${topicId}`);

  // 2. Librarian: what does the shared memory know about this treatment?
  let known = {} as Recall;
  await log.step('librarian', 'decisions', `How were appeals for ${summary.name} decided?`, async (tools) => {
    const family = summary.parent === null ? summary.name : '';
    known = await recall(tools, memoryQuestion(treatment, condition, family), summary);
    const { learned } = known;
    return {
      summary: learned
        ? `The memory had no card for ${summary.name}. I wrote it from ${summary.won + summary.lost} decisions and had the same search replayed: the best match went from ${learned.scores[0].toFixed(2)} to ${learned.scores[1].toFixed(2)}.`
        : `Found the card for ${summary.name}, which sums up ${summary.won + summary.lost} decisions.`,
      reasoning: learned
        ? 'The search brought back other treatments. Writing the card once serves every later patient with the same request.'
        : 'The card carries the title of this very treatment, so it can be used.',
      plan: ['search in the words of the letter', 'write the card if it is not there', 'replay the same search'],
      sources: [cardName(summary)],
    };
  });
  say(`${topicId}: card ${known.known ? 'known' : 'learned'}, ${known.card.length} characters`);

  // 3. Examiner: which document is missing? It reads the facts, the card and the lessons from Meko; SQL checks it.
  let before: Ranked[] = [];
  let lost = 0;
  let facts: Fact[] = [];
  let asks: Fact[] = [];
  let lessons: SharedLesson[] = [];
  let gap = {} as CaseRun['gap'];
  let request = '';
  await log.step('examiner', 'patient', 'Which document is missing?', async (tools) => {
    const [memories, promoted] = await Promise.all([tools.memories('patient'), tools.memories('decisions', true)]);
    facts = readFacts(memories);
    asks = readAsks(memories);
    const shown = new Set(facts.map((fact) => fact.kind));
    const counted = await tools.count(ledger.rank(topicId, shown));
    before = counted.ranked;
    lost = counted.lost;
    const choice = await decide({
      request: treatment,
      condition,
      facts,
      asks,
      card: known.card,
      model,
      counts: before,
      naming: async (kind, term) => (await tools.count(ledger.naming(topicId, kind, term))).times,
    });
    const { kind, term } = choice;
    lessons = readLessons(promoted).filter((lesson) => lesson.kind === kind);
    const alike = async (outcome: 'lost' | 'won'): Promise<Precedent[]> =>
      (await tools.count(ledger.alike(topicId, kind, outcome, shown, condition, term))).found;
    const lostWithout = before.find((row) => row.kind === kind)?.lostWithout ?? 0;
    gap = {
      ...choice,
      askWhom: EVIDENCE[kind].from,
      lost,
      lostWithout,
      lostLikeThis: await alike('lost'),
      wonLikeThis: await alike('won'),
    };
    request = `Please send one document from the chart of ${file.person}: ${choice.document}. It is needed for the appeal of ${file.request}.`;
    return {
      summary: `Missing: ${choice.document}. In ${lostWithout} of the ${lost} lost appeals for ${summary.name}, the reviewer said the file did not show ${EVIDENCE[kind].label.toLowerCase()}${choice.named > 0 ? `, and ${choice.named} of them named ${term}` : ''}.`,
      reasoning: choice.why,
      plan: [
        'read the facts of this file and the card',
        'choose the document that fits this patient',
        'count in SQL how many reviewers asked for it',
        'find the decisions most like this one',
      ],
      sources: [cardName(summary), ...[...gap.lostLikeThis, ...gap.wonLikeThis].map((item) => item.id)],
    };
  });
  say(`missing ${gap.kind}: ${gap.document} (${gap.term}, named ${gap.named}); lessons ${lessons.length}`);

  // 4. Clinic: finds the page in its own chart. It receives the request and the lessons, and nothing else of the case.
  let searches: Search[] = [];
  let added = {} as Page;
  await log.step('clinic', 'clinic', request, async (tools) => {
    const found = await huntPage({
      request,
      lessons: lessons.map((lesson) => lesson.text),
      search: (words) => tools.lookUp('clinic', words, 5),
      files: new Set(file.clinicPages.map((page) => page.id)),
      model,
    });
    searches = found.searches;
    const page = file.clinicPages.find((item) => item.id === found.file);
    if (!page) throw new Error(`the clinic found no page for ${gap.kind}: ${JSON.stringify(searches)}`);
    // The clinic has no reason to see the patient's own file, and cannot.
    await tools.memories('patient').catch(() => undefined);
    added = { ...page, proves: [], added: true };
    return {
      summary: `Found after ${searches.length === 1 ? 'one search' : `${searches.length} searches`} in the chart: ${page.title}, from ${page.from}. Sent this page only.`,
      reasoning: found.why,
      plan: searches.map((search) => `search “${search.words}”`),
      sources: [page.id],
    };
  });

  // 5. Examiner again: does the page close the gap?
  let after: Ranked[] = [];
  await log.step('examiner', 'patient', 'Does the new page close the gap?', async (tools) => {
    const read = await readPage(added, model);
    hashes.set(added.id, await tools.keep('patient', `${added.id}.md`, added.text));
    await saveFacts(tools, read.facts, []);
    facts = readFacts(await tools.memories('patient'));
    after = (await tools.count(ledger.rank(topicId, new Set(facts.map((fact) => fact.kind))))).ranked;
    const proof = facts.find((fact) => fact.page === added.id && fact.kind === gap.kind);
    if (!proof) throw new Error(`${added.id} does not prove ${gap.kind}: ${JSON.stringify(read.facts)}`);
    return {
      summary: `Yes. ${added.title} documents it: “${proof.quote}”. The file is ready.`,
      reasoning: 'The new page was read by the same rules as the others, and the count was made again.',
      sources: [added.id],
    };
  });

  // 6. Writer: reads the pages back from Meko and drafts the letter. Sentences its sources don't support are refused.
  let letter: CheckedSentence[] = [];
  let refused: CheckedSentence[] = [];
  let packetHash: string | null = null;
  await log.step('writer', 'patient', 'Write the appeal', async (tools) => {
    const pages = await Promise.all(
      [...hashes].map(async ([id, hash]) => ({ id, text: await tools.fetch('patient', hash, `${id}.md`) })),
    );
    const heading = (id: string): string => {
      const { title, from, stamp } = titles.get(id) as Page;
      return `${title}, ${from}, ${stamp}`;
    };
    const sources: Source[] = [
      ...pages.map(({ id, text }) => ({ id, text: `${heading(id)}\n${text}` })),
      ...[...gap.lostLikeThis.slice(0, 1), ...gap.wonLikeThis.slice(0, 1)].map(decisionSource),
    ];
    const written = await writeLetter({
      about: `Patient: ${file.person}. Plan: ${file.plan}. Treatment: ${file.request}.`,
      added: added.id,
      sources,
      model,
    });
    letter = written.letter;
    refused = written.refused;
    const packet = [
      `# Appeal: ${file.request} for ${file.person}`,
      '',
      ...letter.map((item) => `${item.text} [${item.sources.join(', ')}]`),
      '',
      '## Pages attached',
      ...[...hashes].map(([id, hash]) => `- ${heading(id)}, sha256 ${hash}`),
    ].join('\n');
    packetHash = await tools.keep('patient', `appeal-${file.id}.md`, packet);
    return {
      summary: `${letter.length} sentences, each with the words it relies on. ${refused.length} refused on the way. ${pages.length} pages attached.`,
      reasoning:
        'Plain code refuses a sentence whose quoted words or numbers are not in its source. A second reader then refuses what the source does not say.',
      plan: ['read the pages back', 'draft', 'check each sentence twice', 'store the packet'],
      sources: [...new Set(letter.flatMap((item) => item.sources))],
    };
  });

  // 7. Learner: what can the next patient use? Nothing personal leaves, and only the person can share it.
  let draft: LessonDraft = { drafts: [], text: '', same: null };
  let shared = false;
  let memoryId: string | null = null;
  await log.step('learner', 'decisions', 'What can the next patient learn from this?', async (tools) => {
    draft = await draftLesson({ kind: gap.kind, page: added, known: lessons, names: file.names, model });
    const { text, same } = draft;
    if (text === '' && !same)
      return {
        summary: 'No lesson could be written without personal details, so none was kept.',
        reasoning: 'The privacy rule refused every draft.',
      };
    memoryId = await tools.remember('decisions', same ? storedConfirmation(same.id) : storedLesson(gap.kind, text), {
      kind: gap.kind,
    });
    shared = await options.share(same ? `It worked for me too: ${same.text}` : text);
    if (shared) await tools.call('decisions', 'memory_promote', { memory_ids: [memoryId] }, same?.text ?? text);
    const what = same ? `an earlier lesson worked again: ${same.text}` : text;
    return {
      summary: shared ? `Shared with every patient: ${what}` : `Kept private: ${what}`,
      reasoning: same
        ? 'The memory already had this lesson, so the case confirms it. A lesson more patients confirm is read first.'
        : 'Names, dates and numbers are refused by rule. The patient decides whether the rest is shared.',
      plan: ['read the earlier lessons', 'write a new one or confirm one', 'ask the patient'],
    };
  });

  const proves = (id: string) => facts.filter((fact) => fact.page === id);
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
    pages: [...file.pages, added].map((page) => ({ ...page, proves: proves(page.id) })),
    before,
    after,
    asks,
    gap,
    request_: { to: file.clinic, text: request },
    recall: known,
    helpedBy: lessons,
    searches,
    letter,
    refused,
    lesson: { drafts: draft.drafts, text: draft.text, confirms: draft.same, shared, memoryId },
    refusals: log.refusals,
    packetHash,
    steps: log.steps,
  };
}

/** The text a clinic's chart is searched by: the title carries the file name, so a passage can be traced to its page. */
export const chartPage = (page: Pick<Page, 'id' | 'title' | 'text'>): string =>
  `# ${page.title}, file ${page.id}\n\n${page.text}\n`;
