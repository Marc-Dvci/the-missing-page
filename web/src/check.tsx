/** Anyone's own denial: add the letter and the pages of the file, get the page to add first. */
import { useMemo, useRef, useState } from 'preact/hooks';
import { closest } from '../../src/core/card.ts';
import { EVIDENCE, EVIDENCE_KINDS, type EvidenceKind, MEDICINE_KINDS } from '../../src/core/evidence.ts';
import { missingPages } from '../../src/core/gap.ts';
import type { CheckedSentence } from '../../src/core/letter.ts';
import { type Topic, treatmentNames } from '../../src/core/topics.ts';
import { type ArchiveFile, useArchive, useFile, useTopic } from './data.ts';
import { LetterText } from './letter.tsx';
import { LiveMemory } from './live.tsx';
import { ask, pageTitle, picturesOf, type ReadPage, readPage } from './pages.ts';
import { AlsoWorth, count, Hole, inline, Loading, OpenPage, Pair, percent, Sheet, Tally } from './parts.tsx';

interface Example {
  id: string;
  label: string;
  pages: string[];
  /** What the clinic sends back once it is asked. */
  answer: string;
}

/** Topics whose name or spelling contains what was typed, the most decided first. */
export function findTopics(file: ArchiveFile, typed: string): (Topic & { decided: number })[] {
  const wanted = typed.toLowerCase().trim();
  if (wanted.length < 2) return [];
  const names = [wanted, ...treatmentNames(typed)];
  return [...file.archive.map.topics.values()]
    .filter((topic) =>
      names.some((name) => [topic.name.toLowerCase(), ...topic.names].some((spelling) => spelling.includes(name))),
    )
    .map((topic) => {
      const { won = 0, lost = 0 } = file.archive.counts.get(topic.id) ?? {};
      return { ...topic, decided: won + lost };
    })
    .sort((a, b) => Number(b.parent !== null) - Number(a.parent !== null) || b.decided - a.decided)
    .slice(0, 7);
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
        placeholder="Zepbound, MRI, residential treatment, Humira…"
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

function Letter({
  topicId,
  kind,
  condition,
  added,
  pages,
}: {
  topicId: string;
  kind: EvidenceKind;
  condition: string;
  /** The page that was missing, "p3", or null when the file had it from the start. */
  added: string | null;
  pages: ReadPage[];
}) {
  const [state, setState] = useState<'idle' | 'writing' | 'done'>('idle');
  const [letter, setLetter] = useState<CheckedSentence[]>([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const start = async () => {
    setError('');
    setState('writing');
    try {
      const answer = await ask<{ letter: CheckedSentence[] }>('/api/letter', {
        topic: topicId,
        kind,
        condition,
        added,
        pages: pages.map(({ text }) => ({ text })),
      });
      setLetter(answer.letter);
      setState('done');
    } catch (problem) {
      setError((problem as Error).message);
      setState('idle');
    }
  };
  const nameOf = (id: string): string => {
    const page = /^p(\d+)$/.exec(id);
    return page ? pageTitle(pages[Number(page[1]) - 1]?.text ?? '') : `Decision ${id}`;
  };
  return (
    <section class="letter">
      <h2>Your appeal letter</h2>
      {state !== 'done' && (
        <>
          <p>
            It is written from your pages and two real decisions. Every sentence has to name its source, and a number
            that isn’t in that source is refused.
          </p>
          <button type="button" class="act" onClick={start} disabled={state === 'writing'}>
            {state === 'writing' ? 'Writing and checking…' : 'Write the letter'}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {state === 'done' && (
        <>
          <LetterText letter={letter} nameOf={nameOf} />
          <div class="actions">
            <button
              type="button"
              class="act"
              onClick={() => {
                navigator.clipboard?.writeText(letter.map((sentence) => sentence.text).join(' ')).catch(() => {});
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy the letter'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

export function CheckScreen() {
  const { value: file, error } = useArchive();
  const { value: examples } = useFile<Example[]>('examples.json');
  const [pages, setPages] = useState<ReadPage[]>([]);
  const [draft, setDraft] = useState('');
  const [reading, setReading] = useState(0);
  const [problem, setProblem] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<EvidenceKind>>(new Set());
  const [open, setOpen] = useState<number | null>(null);
  /** The page the visitor has asked for. It stays the one to wait for, whatever comes in meanwhile. */
  const [asked, setAsked] = useState<EvidenceKind | null>(null);
  const [example, setExample] = useState<Example | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const topicId = chosen ?? pages.find((page) => page.topic)?.topic ?? null;
  const topic = useTopic(topicId);
  if (!file) return <Loading error={error} />;

  const shown = new Set([...ticked, ...pages.flatMap((page) => page.proves.map((item) => item.kind))]);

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
    setExample(null);
  };
  const toggle = (kind: EvidenceKind) => {
    const copy = new Set(ticked);
    if (!copy.delete(kind)) copy.add(kind);
    setTicked(copy);
  };

  const [best, ...others] = topicId ? missingPages(file.archive, topicId, shown) : [];
  const facts = topic.value?.kinds.find((item) => item.kind === best?.kind);
  const message =
    best && topic.value
      ? `I am appealing a denied request (${topic.value.name}). Please send me ${EVIDENCE[best.kind].ask}.`
      : '';
  // The page the visitor waited for, or the one reviewers miss most for this treatment when the file had it all along.
  const wanted = asked ?? (topicId ? missingPages(file.archive, topicId, [])[0]?.kind : null) ?? null;
  const answered = pages.findIndex((page) => page.proves.some((item) => item.kind === wanted));
  const complete = answered >= 0;
  const total = pages.length + (complete ? 0 : 1);
  const condition = pages.map((page) => page.condition).join(' ');
  const [lostOne] = closest(facts?.gaps ?? [], condition);
  const [wonOne] = closest(facts?.wins ?? [], condition);

  return (
    <>
      {complete && topic.value && wanted ? (
        <>
          <h1>{asked ? 'Your file is ready to send.' : 'Your file has the page reviewers miss most.'}</h1>
          <p class="lead">
            It {asked && 'now '}shows <strong>{EVIDENCE[wanted].label.toLowerCase()}</strong>: “
            {inline(pages[answered].proves.find((item) => item.kind === wanted)?.quote)}”.
            {!asked && best && facts && facts.lostWithout > 0 && (
              <>
                {' '}
                If you can, also ask for {EVIDENCE[best.kind].ask}: it was missing in {facts.lostWithout} of the{' '}
                {topic.value.lost} lost appeals.
              </>
            )}
          </p>
        </>
      ) : best && topic.value ? (
        <>
          <h1>Add this page before you appeal.</h1>
          <p class="lead">
            Your file for {topic.value.name} is missing <strong>{EVIDENCE[best.kind].label.toLowerCase()}</strong>.
            {facts && facts.lostWithout > 0
              ? ` The reviewer said the same in ${facts.lostWithout} of the ${topic.value.lost} appeals that were lost.`
              : ' Few appeals for this treatment name a missing page, so the answer leans on similar ones.'}
          </p>
          <div class="ask">
            <p class="typed">{message}</p>
            <p class="soft small">Send it to {EVIDENCE[best.kind].from}.</p>
          </div>
        </>
      ) : (
        <>
          <h1>Check your own denial.</h1>
          <p class="lead">
            Add the denial letter, then the pages of your file. They are compared with {count(file.source.decisions)}{' '}
            real appeals, and you get the one page to add first.
          </p>
        </>
      )}

      {best && topic.value && (
        <div class="actions">
          {!complete && (
            <button
              type="button"
              class={asked ? 'quiet' : 'act'}
              onClick={() => {
                navigator.clipboard?.writeText(message).catch(() => {});
                setAsked(best.kind);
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
          <button type="button" class="link" onClick={startAgain}>
            Start again
          </button>
        </div>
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
                quotes={index === answered ? [page.proves.find((item) => item.kind === wanted)?.quote ?? ''] : []}
                open={open === index}
                onOpen={() => setOpen(open === index ? null : index)}
              />
            ))}
            {Array.from({ length: reading }, (_, index) => (
              <div key={index} class="hole reading" aria-live="polite">
                <strong>Reading this page…</strong>
              </div>
            ))}
            {best && !complete && reading === 0 && (
              <Hole label={EVIDENCE[best.kind].label} index={pages.length} total={total} />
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
              index={open}
              total={total}
            />
          )}
        </section>
      )}

      {topicId && topic.value && pages.length > 1 && complete && wanted && (
        <Letter
          key={pages.length}
          topicId={topicId}
          kind={wanted}
          condition={condition}
          added={asked ? `p${answered + 1}` : null}
          pages={pages}
        />
      )}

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
            class={best ? 'quiet' : 'act'}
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
          <span class="soft small">Pages are read once. This site keeps none of them.</span>
        </div>
        {problem && <p role="alert">{problem}</p>}
        {pages.length === 0 && examples && (
          <p style="margin-top:20px">
            No letter at hand? Try one:{' '}
            {examples.map((item, index) => (
              <span key={item.id}>
                {index > 0 && ', '}
                <button
                  type="button"
                  class="link"
                  disabled={reading > 0}
                  onClick={() => {
                    setExample(item);
                    add(item.pages.map(async (text) => ({ text })));
                  }}
                >
                  {item.label}
                </button>
              </span>
            ))}
          </p>
        )}
      </section>

      {!topicId && reading === 0 && (
        <section>
          <h2>{pages.length === 0 ? 'Or choose what was refused' : 'What was refused?'}</h2>
          <ChooseTreatment file={file} onChoose={setChosen} />
        </section>
      )}

      {topicId && best && topic.value && !complete && (
        <>
          <section>
            <h2>Why this page</h2>
            {facts && facts.lostWithout > 0 && (
              <>
                <p>
                  Reviewers cited it in {percent(facts.wonShown, topic.value.won)} of the {topic.value.won} appeals for{' '}
                  {topic.value.name} that won. It was missing in {facts.lostWithout} of the {topic.value.lost} that were
                  lost.
                </p>
                <Tally gone={facts.lostWithout} total={topic.value.lost} />
              </>
            )}
            <Pair lost={lostOne && { ...lostOne, won: false }} won={wonOne && { ...wonOne, won: true }} />
            {others.length > 0 && <AlsoWorth rest={others.slice(0, 2)} />}
          </section>

          <details class="ticks">
            <summary>Your file shows more than these pages? Tick it here</summary>
            <div class="choices">
              {EVIDENCE_KINDS.filter((kind) => !MEDICINE_KINDS.includes(kind)).map((kind) => (
                <label key={kind}>
                  <input type="checkbox" checked={shown.has(kind)} onChange={() => toggle(kind)} />
                  <span>{EVIDENCE[kind].label}</span>
                </label>
              ))}
            </div>
            <button type="button" class="link" onClick={() => setChosen(null)} hidden={!chosen}>
              Change the treatment
            </button>
          </details>
        </>
      )}

      {topicId && topic.value && (
        <LiveMemory
          key={topicId}
          topicId={topicId}
          name={topic.value.name}
          decided={topic.value.won + topic.value.lost}
        />
      )}
    </>
  );
}
