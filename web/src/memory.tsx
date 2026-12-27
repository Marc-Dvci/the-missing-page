/** How the shared memory grows: cards it writes when a search misses, lessons from patients, and the test of both. */
import { useEffect, useState } from 'preact/hooks';
import type { Hunted } from '../../pipeline/lessons.ts';
import type { Lesson, Recall } from '../../src/agents/learn.ts';
import type { SharedLesson } from '../../src/agents/lessons.ts';
import { LearningChart, SameModel } from './chart.tsx';
import { type Evaluation, useFile } from './data.ts';
import { ask } from './pages.ts';
import { count, Loading, Slip, Table } from './parts.tsx';
import { time } from './steps.tsx';

interface Holds {
  lessons: SharedLesson[];
  known: number;
  unknown: { id: string; name: string; decided: number }[];
}

/** One small page per treatment: a hole while the memory has no card for it. */
function Pages({ lessons, has, label }: { lessons: Lesson[]; has: (lesson: Lesson) => boolean; label: string }) {
  const found = lessons.filter(has).length;
  return (
    <figure class="row-of-pages">
      <figcaption>
        <strong>
          {found} of {lessons.length}
        </strong>{' '}
        {label}
      </figcaption>
      <div class="tally" role="img" aria-label={`${found} of ${lessons.length} ${label}`}>
        {lessons.map((lesson) => (
          <i key={lesson.id} class={has(lesson) ? 'here' : 'gone'} title={lesson.name} />
        ))}
      </div>
    </figure>
  );
}

/** Lets a visitor teach the live memory a treatment nobody has asked about yet. */
function Teach({ holds, refresh }: { holds: Holds; refresh: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ name: string; decided: number; recall: Recall & { took: number } } | null>(
    null,
  );
  const [error, setError] = useState('');
  const teach = async ({ id, name, decided }: Holds['unknown'][number]) => {
    setError('');
    setAnswer(null);
    setBusy(name);
    try {
      setAnswer({ name, decided, recall: await ask(`/api/memory/${id}`, {}) });
      refresh();
    } catch (problem) {
      setError((problem as Error).message);
    }
    setBusy(null);
  };
  const { learned } = answer?.recall ?? {};
  return (
    <>
      <h3>Teach it one now</h3>
      <p>
        The live memory holds cards for {holds.known} treatments. Nobody has asked about these yet. Pick one, and the
        search will miss, the Librarian will write the card, and Meko will replay the same search.
      </p>
      <div class="chips">
        {holds.unknown.slice(0, 8).map((item) => (
          <button key={item.id} type="button" class="quiet" disabled={busy !== null} onClick={() => teach(item)}>
            {item.name}
          </button>
        ))}
      </div>
      <div class="live" aria-live="polite">
        {busy && <p class="soft">Asking about {busy}, then writing its card…</p>}
        {answer && learned && (
          <>
            <p>
              The first search brought back other treatments. The Librarian wrote the card for {answer.name} from{' '}
              {count(answer.decided)} decisions. Replayed, the same search went from a best match of{' '}
              {learned.scores[0].toFixed(2)} to <strong>{learned.scores[1].toFixed(2)}</strong>, which Meko grades{' '}
              <span class={`band ${learned.after}`}>{learned.after}</span>. It took {time(answer.recall.took)}.
            </p>
            <details>
              <summary>Read the new card</summary>
              <pre class="card">{answer.recall.card.trim()}</pre>
            </details>
          </>
        )}
        {answer && !learned && answer.recall.known && (
          <p>Someone taught it {answer.name} a moment before you. The card came back at the first search.</p>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
    </>
  );
}

/** How many searches each of the sixteen patients needed, without lessons and with them. */
function Hunts({ hunts }: { hunts: { alone: Hunted[]; together: Hunted[] } }) {
  const row = (name: string, items: Hunted[]) => {
    const total = items.reduce((sum, item) => sum + item.searches.length, 0);
    return (
      <tr>
        <td>{name}</td>
        {items.map((item) => (
          <td key={item.id} class="num" title={item.searches.map((search) => search.words).join(' · ')}>
            {item.right ? item.searches.length : '–'}
          </td>
        ))}
        <td class="num">
          <strong>{total}</strong>
        </td>
      </tr>
    );
  };
  return (
    <Table label="Searches each patient's page took">
      <table class="steps hunts">
        <thead>
          <tr>
            <th>Searches needed by patient</th>
            {hunts.alone.map((item, index) => (
              <th key={item.id} class="num">
                {index + 1}
              </th>
            ))}
            <th class="num">All</th>
          </tr>
        </thead>
        <tbody>
          {row('Without lessons', hunts.alone)}
          {row('With the lessons of those before', hunts.together)}
        </tbody>
      </table>
    </Table>
  );
}

export function MemoryScreen() {
  const { value: evaluation, error } = useFile<Evaluation>('evaluation.json');
  const learning = useFile<Lesson[]>('learning.json');
  const hunts = useFile<{ alone: Hunted[]; together: Hunted[] }>('lessons.json');
  const [holds, setHolds] = useState<Holds | null>(null);
  const refresh = () => {
    ask<Holds>('/api/memory').then(setHolds, () => setHolds(null));
  };
  useEffect(refresh, []);
  if (!evaluation) return <Loading error={error} />;
  const lessons = learning.value ?? [];
  const firsts = hunts.value?.together.filter((item) => item.lessons === 0).length ?? 0;
  return (
    <>
      <h1>The same model names the right document more often once it can read the memory.</h1>
      <p class="lead">
        The test: {count(evaluation.cases)} appeals lost since {evaluation.testFrom} that a document could have
        answered. The reviewer’s reasons are hidden, and the memory stops at the end of {evaluation.archiveUntil}. Was
        the document the reviewer missed among the first three answers?
      </p>
      <SameModel evaluation={evaluation} />

      <h2>It gets better as it reads</h2>
      <LearningChart evaluation={evaluation} />

      <h2>It notices what it doesn’t know</h2>
      <p>
        Every treatment has one card, a page that sums up its decisions in the reviewers’ own words. When a patient asks
        about a treatment and its card doesn’t come back, the Librarian writes it, and Meko replays the very same
        search. This is what happened with {lessons.length} of the most appealed treatments, each asked about in the
        words of a real appeal.
      </p>
      {lessons.length > 0 && (
        <>
          <Pages
            lessons={lessons}
            has={(lesson) => lesson.asked.known}
            label="cards were there for the first patient"
          />
          <Pages
            lessons={lessons}
            has={(lesson) => Boolean(lesson.later?.known)}
            label="were there for the next one, who asked in other words"
          />
        </>
      )}
      {holds && holds.unknown.length > 0 && <Teach holds={holds} refresh={refresh} />}

      <h2>Patients teach each other</h2>
      {hunts.value && (
        <>
          <p>
            Sixteen patients each need one page from a clinic archive of 224, where many pages mention their case and
            one proves it. The first {firsts} had nobody to learn from. Each one who finds the page leaves a lesson, or
            confirms an earlier one, and the clinic’s agent reads those before it searches.
          </p>
          <Hunts hunts={hunts.value} />
        </>
      )}
      {holds && holds.lessons.length > 0 && (
        <>
          <h3>What the live memory has learned from patients so far</h3>
          {holds.lessons.slice(0, 4).map((lesson) => (
            <Slip key={lesson.id}>
              {lesson.text}
              {lesson.confirmed > 0 && (
                <span class="soft"> Confirmed {lesson.confirmed === 1 ? 'once' : `${lesson.confirmed} times`}.</span>
              )}
            </Slip>
          ))}
        </>
      )}
    </>
  );
}
