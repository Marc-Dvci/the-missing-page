/** Anyone's own denial: add the letter and the pages of the file, and the agents name the document to add first. */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { CaseRun } from '../../src/agents/run-log.ts';
import { closest } from '../../src/core/card.ts';
import { EVIDENCE, EVIDENCE_KINDS, type EvidenceKind, MEDICINE_KINDS } from '../../src/core/evidence.ts';
import { missingPages, settle } from '../../src/core/gap.ts';
import { type Topic, treatmentNames } from '../../src/core/topics.ts';
import { adjustments, type Weights, weigh } from '../../src/core/weigh.ts';
import { type ArchiveFile, load, useArchive, useFile, useTopic } from './data.ts';
import { TeachNext } from './lesson.tsx';
import { Letter } from './letter.tsx';
import { useAgents } from './live.ts';
import { pageTitle, picturesOf, type ReadPage, readPage } from './pages.ts';
import { AlsoWorth, count, Hole, inline, Loading, OpenPage, Pair, percent, Sheet, Slip, Tally } from './parts.tsx';
import { LiveSteps } from './steps.tsx';

interface Example {
  id: string;
  label: string;
  pages: string[];
  /** What the clinic sends back once it is asked. */
  answer: string;
}

/** Topics whose name or spelling contains what was typed, the most decided first. */
export function findTopics(file: ArchiveFile, typed: string, most = 7): (Topic & { decided: number })[] {
  const wanted = typed.toLowerCase().trim();
  if (wanted.length < 2) return [];
  const names = [wanted, ...treatmentNames(typed)];
  const words = wanted.split(/\s+/);
  return [...file.archive.map.topics.values()]
    .filter((topic) => {
      const spellings = [topic.name.toLowerCase(), ...topic.names];
      return (
        names.some((name) => spellings.some((spelling) => spelling.includes(name))) ||
        words.every((word) => spellings.some((spelling) => spelling.includes(word)))
      );
    })
    .map((topic) => {
      const { won = 0, lost = 0 } = file.archive.counts.get(topic.id) ?? {};
      return { ...topic, decided: won + lost };
    })
    .filter((topic) => topic.decided >= 5)
    .sort((a, b) => Number(b.parent !== null) - Number(a.parent !== null) || b.decided - a.decided)
    .slice(0, most);
}

function ChooseTreatment({ file, onChoose }: { file: ArchiveFile; onChoose: (id: string) => void }) {
  const [typed, setTyped] = useState('');
  const found = useMemo(() => findTopics(file, typed), [file, typed]);
  return (
    <div style="max-width:620px">
      <input
        class="field"
        type="search"
        aria-label="What was refused?"
        placeholder="Zepbound, back MRI, residential treatment, Humira…"
        value={typed}
        onInput={(event) => setTyped(event.currentTarget.value)}
      />
      <ul class="suggest">
        {found.map((topic) => (
          <li key={topic.id}>
            <button type="button" onClick={() => onChoose(topic.id)}>
              <span>{topic.name}</span>
              <span class="soft">{count(topic.decided)} appeals</span>
            </button>
          </li>
        ))}
      </ul>
      {typed.trim().length >= 3 && found.length === 0 && (
        <p class="soft">Nothing under that name. Try the generic name, or the type of care.</p>
      )}
    </div>
  );
}

const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The headline says as much as the count allows, and no more. */
const headline = (share: number, asked: boolean): string => {
  if (asked) return 'Your plan’s letter says what is missing.';
  if (share >= 0.25) return 'Add this document before you appeal.';
  if (share >= 0.1) return 'Start with this document.';
  return 'No single document stands out here. This one comes first.';
};

export function CheckScreen({ file: caseId }: { file: string | null }) {
  const { value: file, error } = useArchive();
  const { value: examples } = useFile<Example[]>('examples.json');
  const [pages, setPages] = useState<ReadPage[]>([]);
  const [draft, setDraft] = useState('');
  const [reading, setReading] = useState(0);
  const [problem, setProblem] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<EvidenceKind>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  /** The document the visitor has asked for. It stays the one to wait for, whatever comes in meanwhile. */
  const [asked, setAsked] = useState<{ kind: EvidenceKind; term: string } | null>(null);
  const [never, setNever] = useState(false);
  const [example, setExample] = useState<Example | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const topicId = chosen ?? pages.find((page) => page.topic)?.topic ?? null;
  const topic = useTopic(topicId);
  const weights = useFile<Weights>('weights.json');
  const run = useAgents(topicId, pages, reading === 0 && asked === null && ticked.size === 0);

  /** Reads several pages at once and adds them in the order they were given. */
  const add = async (given: Promise<{ text: string } | { image: string }>[]) => {
    setProblem('');
    setReading(given.length);
    const read = await Promise.allSettled(given.map(async (page) => readPage(await page)));
    setPages((before) => [...before, ...read.flatMap((item) => (item.status === 'fulfilled' ? [item.value] : []))]);
    const failed = read.find((item) => item.status === 'rejected');
    if (failed) setProblem((failed.reason as Error).message);
    setReading(0);
  };
  const start = (item: Example) => {
    setExample(item);
    add(item.pages.map(async (text) => ({ text })));
  };

  // "Run it live" on a patient's screen opens this one with that patient's file.
  useEffect(() => {
    if (!caseId) return;
    load<CaseRun>(`runs/${caseId}.json`).then(({ person, pages: all }) =>
      start({
        id: caseId,
        label: person,
        pages: all.filter((page) => !page.added).map((page) => page.text),
        answer: all.find((page) => page.added)?.text ?? '',
      }),
    );
  }, [caseId]);

  if (!file) return <Loading error={error} />;
  const addFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    setReading(files.length);
    const pictures = await Promise.all([...files].map(picturesOf)).catch(() => null);
    if (!pictures) {
      setReading(0);
      setProblem('That file could not be opened. Add a photo or a PDF.');
      return;
    }
    await add(pictures.flat().map(async (image) => ({ image })));
  };
  const startAgain = () => {
    setPages([]);
    setChosen(null);
    setTicked(new Set());
    setOpen(null);
    setProblem('');
    setAsked(null);
    setNever(false);
    setExample(null);
    if (caseId) location.hash = '/check';
  };
  const toggle = (kind: EvidenceKind) => {
    const copy = new Set(ticked);
    if (!copy.delete(kind)) copy.add(kind);
    setTicked(copy);
  };

  const shown = new Set([...ticked, ...pages.flatMap((page) => page.proves.map((item) => item.kind))]);
  const condition = pages.find((page) => page.condition)?.condition ?? '';
  const refusedName = pages.find((page) => page.treatment)?.treatment;
  const plain = topicId ? missingPages(file.archive, topicId, shown) : [];
  const patient = { topic: topicId ?? '', treatment: refusedName ?? topic.value?.name ?? '', condition, shown };
  const counted = weights.value ? settle(weigh(plain, adjustments(weights.value, patient))) : plain;
  // The agents' answer, unless the visitor ticked boxes or the agents are away. Then the count decides.
  const decided = ticked.size === 0 && run.decided && !shown.has(run.decided.kind) ? run.decided : null;
  const thinking = run.state === 'running' && !run.decided && !asked;
  const kind = asked?.kind ?? decided?.kind ?? counted[0]?.kind ?? null;
  const document = decided?.document ?? (kind ? EVIDENCE[kind].ask : '');
  const facts = kind ? topic.value?.kinds.find((item) => item.kind === kind) : undefined;
  const lost = topic.value?.lost ?? 0;
  const won = topic.value?.won ?? 0;
  const share = facts ? facts.lostWithout / Math.max(1, lost) : 0;
  const theirWords = pages.flatMap((page) => page.asks).find((item) => item.kind === kind)?.quote;
  // The letter's own words for the treatment, with the brand in round brackets.
  const inTheirWords = pages
    .find((page) => page.topic === topicId)
    ?.treatment.replace(/\[/g, '(')
    .replace(/\]/g, ')');
  const message =
    kind && topic.value
      ? `I am appealing the refusal of ${inTheirWords ?? topic.value.name}. Please send me this document: ${inline(document)}.`
      : '';
  const answered = asked ? pages.findIndex((page) => page.proves.some((item) => item.kind === asked.kind)) : -1;
  const complete = answered >= 0;
  const total = pages.length + (complete ? 0 : 1);
  const term = asked?.term ?? decided?.term ?? '';
  const [lostOne] = closest(facts?.gaps ?? [], condition, term);
  const [wonOne] = closest(facts?.wins ?? [], condition, term);
  const unknown = pages.length > 0 && !topicId && reading === 0;
  const others = counted.filter((row) => row.kind !== kind);
  const instead = topic.value?.kinds.find((item) => item.kind === 'cannot_take');

  const steps = topic.value && !complete && (
    <LiveSteps run={run} name={topic.value.name} decided={won + lost} facts={shown.size} />
  );

  return (
    <>
      {complete && kind && topic.value ? (
        <>
          <h1>Your file is ready to send.</h1>
          <p class="lead">
            It now shows <strong>{EVIDENCE[kind].label.toLowerCase()}</strong>: “
            {inline(pages[answered].proves.find((item) => item.kind === kind)?.quote)}”.
          </p>
        </>
      ) : thinking && topic.value ? (
        <>
          <h1>Comparing your file with {count(won + lost)} appeals.</h1>
          <p class="lead">
            The request is for {topic.value.name}. Patients won {percent(won, won + lost)} of these appeals.
          </p>
        </>
      ) : kind && topic.value ? (
        <>
          <h1>{headline(share, Boolean(theirWords))}</h1>
          <p class="lead">
            {theirWords && <>It says: “{inline(theirWords)}”. </>}
            {facts && facts.lostWithout > 0 ? (
              <>
                In {facts.lostWithout} of the {lost} lost appeals for {topic.value.name}, the reviewer said the file did
                not show {EVIDENCE[kind].label.toLowerCase()}
                {decided && decided.named > 0 && (
                  <>
                    , and {decided.named} of them named <strong>{decided.term}</strong>
                  </>
                )}
                .
              </>
            ) : (
              <>
                Few appeals for {topic.value.name} name a missing document, so this leans on what your letter says and
                on similar treatments.
              </>
            )}
          </p>
          <div class="ask">
            <p class="typed">{message}</p>
            <p class="soft small">
              Send it to {EVIDENCE[kind].from}.{decided?.why && ` ${decided.why}`}
            </p>
          </div>
        </>
      ) : (
        <>
          <h1>Check your own denial.</h1>
          <p class="lead">
            Add the denial letter, then the pages of your file. The agents compare them with{' '}
            {count(file.source.decisions)} real appeals and name the document to add first.
          </p>
        </>
      )}

      {kind && topic.value && !thinking && (
        <div class="actions">
          {!complete && (
            <button
              type="button"
              class={asked ? 'quiet' : 'act'}
              onClick={() => {
                navigator.clipboard?.writeText(message).catch(() => {});
                setAsked({ kind, term });
              }}
            >
              {asked ? 'Copied' : 'Copy this message'}
            </button>
          )}
          {!complete && asked && example && (
            <button
              type="button"
              class="act"
              disabled={reading > 0}
              onClick={() => add([Promise.resolve({ text: example.answer })])}
            >
              Add the page that came back
            </button>
          )}
          {!complete && !asked && facts && (
            <button type="button" class="link" aria-expanded={never} onClick={() => setNever(!never)}>
              It never happened
            </button>
          )}
          <button type="button" class="link" onClick={startAgain}>
            Start again
          </button>
        </div>
      )}
      {never && !complete && !asked && kind && (
        <p class="aside">
          Then no page can show it, and the step comes before the appeal. Ask your doctor whether to take it now
          {instead && kind !== 'cannot_take' && instead.wonShown > 0
            ? `, or to write down why it is not safe for you: ${percent(instead.wonShown, won)} of the winning files for this treatment showed that.`
            : '.'}
        </p>
      )}

      {thinking && steps}
      {run.state === 'failed' && !complete && (
        <p class="soft small">{run.error ?? 'The agents did not finish.'} The answer above comes from the count.</p>
      )}

      {(pages.length > 0 || reading > 0) && (
        <section class="desk" aria-label="Your file">
          <div class="pages" style={`--pages:${total + reading}`}>
            {pages.map((page, index) => (
              <Sheet
                key={index}
                page={{ title: pageTitle(page.text), stamp: '', text: page.text }}
                index={index}
                total={total}
                fresh
                quotes={index === answered ? [page.proves.find((item) => item.kind === kind)?.quote ?? ''] : []}
                open={open === index}
                onOpen={() => setOpen(open === index ? null : index)}
              />
            ))}
            {Array.from({ length: reading }, (_, index) => (
              <div key={index} class="hole reading" aria-live="polite">
                <strong>Reading this page…</strong>
              </div>
            ))}
            {kind && !thinking && !complete && reading === 0 && (
              <Hole label={EVIDENCE[kind].label} index={pages.length} total={total} />
            )}
          </div>
          {open !== null && pages[open] && (
            <OpenPage
              page={{
                title: pageTitle(pages[open].text),
                stamp: '',
                from: '',
                text: pages[open].text,
                proves: pages[open].proves,
              }}
              asks={pages[open].asks}
              index={open}
              total={total}
            />
          )}
        </section>
      )}

      {decided && !complete && run.lessons.length > 0 && (
        <section>
          <h2>What patients before you learned</h2>
          {run.lessons.slice(0, 2).map((lesson) => (
            <Slip key={lesson.id}>
              {lesson.text}
              {lesson.confirmed > 0 && (
                <span class="soft">
                  {' '}
                  Confirmed by {lesson.confirmed === 1 ? 'one more patient' : `${lesson.confirmed} more patients`}.
                </span>
              )}
            </Slip>
          ))}
        </section>
      )}

      {!thinking && steps}

      {topicId && complete && asked && (
        <Letter
          key={pages.length}
          topicId={topicId}
          kind={asked.kind}
          term={asked.term}
          condition={condition}
          added={`p${answered + 1}`}
          pages={pages}
        />
      )}
      {complete && asked && <TeachNext kind={asked.kind} page={pages[answered]} />}

      <section class="add">
        <h2>{pages.length === 0 ? 'Add the denial letter' : 'Add another page of the file'}</h2>
        <textarea
          class="field"
          rows={pages.length === 0 ? 6 : 3}
          aria-label="Text of the page"
          placeholder="Paste the text here"
          value={draft}
          onInput={(event) => setDraft(event.currentTarget.value)}
        />
        <div class="actions" style="margin-top:12px">
          <button
            type="button"
            class={kind ? 'quiet' : 'act'}
            disabled={reading > 0 || draft.trim().length < 40}
            onClick={() => {
              add([Promise.resolve({ text: draft })]);
              setDraft('');
            }}
          >
            Read this page
          </button>
          <button type="button" class="quiet" disabled={reading > 0} onClick={() => picker.current?.click()}>
            Take a photo or add a PDF
          </button>
          <input
            ref={picker}
            type="file"
            accept="image/*,application/pdf"
            multiple
            hidden
            onChange={(event) => {
              addFiles(event.currentTarget.files);
              event.currentTarget.value = '';
            }}
          />
          <span class="soft small">
            Pages are read once and not kept. The shared memory only hears the treatment and the condition.
          </span>
        </div>
        {problem && <p role="alert">{problem}</p>}
        {pages.length === 0 && reading === 0 && examples && (
          <p style="margin-top:20px">
            No letter at hand? Try one:{' '}
            {examples.map((item, index) => (
              <span key={item.id}>
                {index > 0 && ', '}
                <button type="button" class="link" onClick={() => start(item)}>
                  {item.label}
                </button>
              </span>
            ))}
          </p>
        )}
      </section>

      {!topicId && reading === 0 && (
        <section>
          <h2>{unknown ? 'What was refused?' : 'Or choose what was refused'}</h2>
          {unknown && (
            <p role="status">
              {refusedName
                ? `The letter names “${refusedName}”, which has no page of its own in the archive. Choose the closest treatment or type of care.`
                : 'No treatment was recognised on this page. Choose it here.'}
            </p>
          )}
          <ChooseTreatment file={file} onChoose={setChosen} />
        </section>
      )}

      {topicId && kind && topic.value && !complete && !thinking && (
        <>
          <section>
            <h2>The appeals behind this</h2>
            <p>
              Patients won {won} of these {won + lost} appeals.
              {facts && facts.lostWithout > 0 && (
                <>
                  {' '}
                  Reviewers cited {EVIDENCE[kind].label.toLowerCase()}
                  {EVIDENCE[kind].label.includes(',') ? ',' : ''} in {percent(facts.wonShown, won)} of the appeals that
                  won, and missed it in {percent(facts.lostWithout, lost)} of those that were lost.
                </>
              )}
              {topic.value.unproven / Math.max(1, lost) >= 0.4 && (
                <>
                  {' '}
                  In {topic.value.unproven} lost appeals, the reviewer also found too little evidence for the treatment
                  itself, which takes a published study.
                </>
              )}
            </p>
            {facts && facts.lostWithout > 0 && <Tally gone={facts.lostWithout} total={lost} />}
            <Pair lost={lostOne && { ...lostOne, won: false }} won={wonOne && { ...wonOne, won: true }} />
            {others.length > 0 && <AlsoWorth rest={others.slice(0, 2)} />}
          </section>

          <details class="ticks">
            <summary>Your file shows more than these pages? Tick it here</summary>
            <div class="choices">
              {EVIDENCE_KINDS.filter((item) => !MEDICINE_KINDS.includes(item)).map((item) => (
                <label key={item}>
                  <input type="checkbox" checked={shown.has(item)} onChange={() => toggle(item)} />
                  <span>{capital(EVIDENCE[item].label)}</span>
                </label>
              ))}
            </div>
            <button type="button" class="link" onClick={() => setChosen(null)} hidden={!chosen}>
              Change the treatment
            </button>
          </details>
        </>
      )}
    </>
  );
}
