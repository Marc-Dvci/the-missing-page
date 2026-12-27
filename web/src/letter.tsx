/** An appeal letter, each sentence beside the page or the decision it stands on. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { EvidenceKind } from '../../src/core/evidence.ts';
import type { CheckedSentence } from '../../src/core/letter.ts';
import { ask, pageTitle, type ReadPage } from './pages.ts';

export function LetterText({ letter, nameOf }: { letter: CheckedSentence[]; nameOf: (source: string) => string }) {
  return (
    <ol>
      {letter.map((sentence) => (
        <li key={sentence.text}>
          <span class="typed">{sentence.text}</span>
          <span class="sources">
            {sentence.sources.map((source, index) => (
              <span key={source} class="source-line">
                {nameOf(source)}
                {sentence.words[index] && <q>{sentence.words[index]}</q>}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** What was refused on the way, and why. */
export function Refused({ refused }: { refused: CheckedSentence[] }) {
  if (refused.length === 0) return null;
  return (
    <details class="refused">
      <summary>
        {refused.length} {refused.length === 1 ? 'sentence was' : 'sentences were'} refused on the way
      </summary>
      <ul class="facts">
        {refused.map((sentence, index) => (
          <li key={index}>
            <s>{sentence.text}</s>
            <br />
            <span class="soft small">{sentence.problem}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Letter(props: {
  topicId: string;
  kind: EvidenceKind;
  term: string;
  condition: string;
  /** The page that was missing, "p3". */
  added: string;
  pages: ReadPage[];
}) {
  const { topicId, kind, term, condition, added, pages } = props;
  const [state, setState] = useState<'idle' | 'writing' | 'done'>('idle');
  const [written, setWritten] = useState<{ letter: CheckedSentence[]; refused: CheckedSentence[] } | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const place = useRef<HTMLElement>(null);
  useEffect(() => {
    if (state === 'done') place.current?.scrollIntoView({ block: 'start' });
  }, [state]);
  const start = async () => {
    setError('');
    setState('writing');
    try {
      const body = { topic: topicId, kind, term, condition, added, pages: pages.map(({ text }) => ({ text })) };
      setWritten(await ask('/api/letter', body));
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
    <section class="letter" ref={place}>
      <h2>Your appeal letter</h2>
      {state !== 'done' && (
        <>
          <p>
            It is written from your pages and two real decisions. Every sentence has to quote its source. Then a second
            reader, who sees only the sentence and that source, refuses what the source doesn’t say.
          </p>
          <button type="button" class="act" onClick={start} disabled={state === 'writing'}>
            {state === 'writing' ? 'Writing and checking…' : 'Write the letter'}
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      {written && state === 'done' && (
        <>
          <LetterText letter={written.letter} nameOf={nameOf} />
          <Refused refused={written.refused} />
          <div class="actions">
            <button
              type="button"
              class="act"
              onClick={() => {
                const words = written.letter.map((sentence) => sentence.text).join(' ');
                navigator.clipboard?.writeText(words).catch(() => {});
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
