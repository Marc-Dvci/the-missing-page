/** How the shared memory grows: filled gaps, lessons from patients, and the test that measures it. */
import type { CaseRun } from '../../src/agents/run-log.ts';
import { LearningChart } from './chart.tsx';
import { type Evaluation, useFile, useRun } from './data.ts';
import { count, Loading } from './parts.tsx';

const show = (value: number) => `${Math.round(value * 100)}%`;

function Gaps({ runs }: { runs: CaseRun[] }) {
  return (
    <div class="table-wrap">
      <table class="steps">
        <thead>
          <tr>
            <th>Patient</th>
            <th>Search in Meko</th>
            <th>First match</th>
            <th>After the new card</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => (
            <tr key={run.id}>
              <td>{run.person.split(' ')[0]}</td>
              <td>{run.search.query}</td>
              <td class={`band ${run.search.before}`}>{run.search.before}</td>
              <td class={`band ${run.search.after ?? ''}`}>{run.search.after || 'not needed'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MemoryScreen() {
  const { value: evaluation, error } = useFile<Evaluation>('evaluation.json');
  const ruth = useRun('ruth');
  const daniel = useRun('daniel');
  if (!evaluation) return <Loading error={error} />;
  const { memory, habit, modelAlone, curve } = evaluation;
  const runs = [ruth.value, daniel.value].filter((run): run is CaseRun => run !== null);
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
        <div class="table-wrap">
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
        </div>
      </details>

      <h2>It notices what it doesn’t know</h2>
      <p>
        Meko grades every search. When a match is weak, the Librarian writes the missing card from the archive, adds it
        and replays the same search.
      </p>
      {runs.length > 0 ? <Gaps runs={runs} /> : <Loading error={ruth.error} />}

      <h2>It learns from patients too</h2>
      {ruth.value?.lesson.shared && (
        <>
          <p>
            Ruth’s case left one lesson. She approved it, and Daniel’s agent found it when his own page was missing.
          </p>
          <div class="paper" style="max-width:760px;padding:22px 26px">
            <p class="typed" style="padding:0;margin:0">
              {ruth.value.lesson.text}
            </p>
          </div>
        </>
      )}
    </>
  );
}
