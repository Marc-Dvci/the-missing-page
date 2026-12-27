/** The shared memory, asked live: what it holds on a treatment, and how it fills its own gap when it holds nothing. */
import { useState } from 'preact/hooks';
import type { Learned } from '../../src/agents/learn.ts';
import { ask } from './pages.ts';
import { count } from './parts.tsx';

interface Found {
  quality: string;
  known: boolean;
  ms: number;
  query: string;
  passages: { text: string; score?: number }[];
}

const time = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

export function LiveMemory({ topicId, name, decided }: { topicId: string; name: string; decided: number }) {
  const [busy, setBusy] = useState<'asking' | 'learning' | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [learned, setLearned] = useState<(Learned & { ms: number }) | null>(null);
  const [error, setError] = useState('');

  const start = async () => {
    setError('');
    setBusy('asking');
    try {
      const answer = await ask<Found>(`/api/memory/${topicId}`);
      setFound(answer);
      if (!answer.known) {
        setBusy('learning');
        setLearned(await ask<Learned & { ms: number }>(`/api/memory/${topicId}/learn`, {}));
      }
    } catch (problem) {
      setError((problem as Error).message);
    }
    setBusy(null);
  };

  return (
    <section>
      <h2>What the shared memory knows about this</h2>
      {!found && !busy && !error && (
        <>
          <p>
            Every treatment someone asks about gets a card in Meko, written from its real decisions. Nobody may have
            asked about this one yet. Then the memory learns it while you watch.
          </p>
          <button type="button" class="quiet" onClick={start}>
            Ask Meko about {name}
          </button>
        </>
      )}
      <ol class="live" aria-live="polite">
        {busy === 'asking' && <li class="soft">Searching the shared memory…</li>}
        {found && (
          <li>
            Meko searched the shared memory in {time(found.ms)} and graded the match{' '}
            <span class={`band ${found.quality}`}>{found.quality}</span>.
            {found.known && ' Someone asked before you, so the card was already there.'}
          </li>
        )}
        {busy === 'learning' && (
          <li class="soft">
            Not good enough. The Librarian is writing the card from {count(decided)} decisions, then runs the same
            search again…
          </li>
        )}
        {learned && (
          <li>
            The Librarian wrote the card from {count(decided)} decisions and ran the same search again: the match is now{' '}
            <span class={`band ${learned.after}`}>{learned.after}</span>. It took {time(learned.ms)}, and the next
            person who asks gets it at once.
          </li>
        )}
      </ol>
      {found?.known && found.passages[0] && <pre class="card">{found.passages[0].text}</pre>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
