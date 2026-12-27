/** What the agents do while the visitor waits, one line each. A line opens to what it rests on. */

import type { Run } from './live.ts';
import { count } from './parts.tsx';

export const time = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

export function LiveSteps({ run, name, decided, facts }: { run: Run; name: string; decided: number; facts: number }) {
  const { found, trace, state } = run;
  if (state === 'idle') return null;
  return (
    <ol class="live" aria-live="polite">
      {!found && state === 'running' && (
        <li>
          <b>Librarian</b> <span class="soft">is searching the shared memory in Meko…</span>
        </li>
      )}
      {found && (
        <li>
          <b>Librarian</b>{' '}
          {found.learned ? (
            <>
              found no card for {name}, so it wrote one from {count(decided)} decisions and had Meko replay the search:
              best match {found.learned.scores[0].toFixed(2)}, then {found.learned.scores[1].toFixed(2)}.
            </>
          ) : found.from === 'meko' ? (
            <>
              found the card for {name} in Meko{found.ms > 0 && ` in ${time(found.ms)}`}. It sums up {count(decided)}{' '}
              decisions.
            </>
          ) : (
            <>
              took the card for {name} from the archive. It sums up {count(decided)} decisions.
            </>
          )}
          <details>
            <summary>Read the card</summary>
            <p class="soft small">Asked: “{found.query}”</p>
            <pre class="card">{found.card.trim()}</pre>
          </details>
        </li>
      )}
      {found && (
        <li>
          <b>Examiner</b>{' '}
          {run.decided ? (
            <>
              read the card{facts > 0 && ` and ${facts} ${facts === 1 ? 'fact' : 'facts'} of your file`}, and chose in{' '}
              {time(run.ms ?? 0)}.
            </>
          ) : state === 'running' ? (
            <span class="soft">is comparing your file with the card…</span>
          ) : (
            <>did not finish.</>
          )}
          {trace && (
            <span class="soft small">
              {' '}
              Trace {trace.conversation.slice(0, 8)}, turn {trace.message.slice(0, 8)}.
            </span>
          )}
        </li>
      )}
    </ol>
  );
}
