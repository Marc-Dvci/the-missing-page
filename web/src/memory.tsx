/** How the shared memory grows: filled gaps, lessons from patients, and the test that measures it. */
import { useState } from 'preact/hooks';
import type { Lesson } from '../../src/agents/learn.ts';
import { LearningChart } from './chart.tsx';
import { type Evaluation, useFile, useRun } from './data.ts';
import { count, Loading, Slip, Table } from './parts.tsx';

const show = (value: number) => `${Math.round(value * 100)}%`;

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

function Learning({ lessons }: { lessons: Lesson[] }) {
  const [all, setAll] = useState(false);
  const decided = lessons.reduce((sum, lesson) => sum + lesson.decisions, 0);
  return (
    <>
      <p>
        Meko grades every search. When it doesn’t bring back the card of the treatment that was asked about, the
        Librarian writes that card from the archive, adds it, and Meko replays the very same search. This is what
        happened with {lessons.length} of the most appealed treatments, which cover {count(decided)} decisions.
      </p>
      <Pages lessons={lessons} has={(lesson) => lesson.known} label="treatments found at the first search" />
      <Pages lessons={lessons} has={(lesson) => lesson.after === 'high'} label="found when the search was replayed" />
      <Table label="The learning round, treatment by treatment">
        <table class="steps" style="max-width:860px;margin-top:22px">
          <thead>
            <tr>
              <th>Treatment</th>
              <th class="num">Decisions</th>
              <th>First search</th>
              <th>Replayed</th>
              <th class="num">Best match</th>
            </tr>
          </thead>
          <tbody>
            {lessons.slice(0, all ? undefined : 8).map((lesson) => (
              <tr key={lesson.id}>
                <td>{lesson.name}</td>
                <td class="num">{count(lesson.decisions)}</td>
                <td>
                  <span class={`band ${lesson.before}`}>{lesson.before}</span>
                  {!lesson.known && lesson.before !== 'low' && <span class="soft">, another treatment’s card</span>}
                </td>
                <td class={`band ${lesson.after}`}>{lesson.after}</td>
                <td class="num">
                  {lesson.scores[0].toFixed(2)} → {lesson.scores[1].toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Table>
      {!all && lessons.length > 8 && (
        <div class="actions">
          <button type="button" class="quiet" onClick={() => setAll(true)}>
            Show all {lessons.length}
          </button>
        </div>
      )}
      <p style="margin-top:22px">
        Then it is your turn: pick a treatment nobody has asked about in <a href="#/check">your own denial</a>, and
        watch the memory learn it.
      </p>
    </>
  );
}

export function MemoryScreen() {
  const { value: evaluation, error } = useFile<Evaluation>('evaluation.json');
  const learning = useFile<Lesson[]>('learning.json');
  const ruth = useRun('ruth');
  const daniel = useRun('daniel');
  if (!evaluation) return <Loading error={error} />;
  const { memory, habit, modelAlone, curve } = evaluation;
  return (
    <>
      <h1>Every decision it reads makes the next answer better.</h1>
      <p class="lead">
        The test: take {count(evaluation.cases)} appeals lost since {evaluation.testFrom}, hide the reviewer’s reasons,
        and ask which page was missing. The memory only holds decisions up to {evaluation.archiveUntil}.
      </p>
      <h2>It learns with the archive</h2>
      <LearningChart evaluation={evaluation} />
      <details style="margin-top:14px">
        <summary>The same numbers as a table</summary>
        <Table label="The test, by the last year the memory had read">
          <table class="steps" style="max-width:640px;margin-top:10px">
            <thead>
              <tr>
                <th>Decisions up to</th>
                <th class="num">Decisions read</th>
                <th class="num">Named first</th>
                <th class="num">In the first three</th>
              </tr>
            </thead>
            <tbody>
              {curve.map((point) => (
                <tr key={point.year}>
                  <td>{point.year}</td>
                  <td class="num">{count(point.decisions)}</td>
                  <td class="num">{show(point.first)}</td>
                  <td class="num">{show(point.firstThree)}</td>
                </tr>
              ))}
              {modelAlone && (
                <tr>
                  <td>{modelAlone.model}, no shared memory</td>
                  <td class="num">0</td>
                  <td class="num">{show(modelAlone.first)}</td>
                  <td class="num">{show(modelAlone.firstThree)}</td>
                </tr>
              )}
              <tr>
                <td>Most common gap, always</td>
                <td class="num">0</td>
                <td class="num">{show(habit.first)}</td>
                <td class="num">{show(habit.firstThree)}</td>
              </tr>
              <tr>
                <td>
                  <strong>The shared memory</strong>
                </td>
                <td class="num">{count(curve[curve.length - 1].decisions)}</td>
                <td class="num">
                  <strong>{show(memory.first)}</strong>
                </td>
                <td class="num">
                  <strong>{show(memory.firstThree)}</strong>
                </td>
              </tr>
            </tbody>
          </table>
        </Table>
      </details>

      <h2>It notices what it doesn’t know</h2>
      {learning.value ? <Learning lessons={learning.value} /> : <Loading error={learning.error} />}

      <h2>It learns from patients too</h2>
      {ruth.value?.lesson.shared && daniel.value?.helpedBy && (
        <>
          <p>
            Ruth’s case left one lesson. Names, dates and numbers are refused by rule, and it stayed private until she
            said yes:
          </p>
          <Slip>{ruth.value.lesson.text}</Slip>
          <p style="margin-top:22px">
            Daniel has another illness, another plan and another clinic. When his agent wrote to that clinic, it added
            Ruth’s lesson to the request, and never learned whose it was.
          </p>
        </>
      )}
    </>
  );
}
