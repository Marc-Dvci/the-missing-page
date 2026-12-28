/** A visitor who found the missing page can leave what they learned for the next patient. Nothing goes without a yes. */
import { useState } from 'preact/hooks';
import type { Draft, SharedLesson } from '../../src/agents/lessons.ts';
import type { EvidenceKind } from '../../src/core/evidence.ts';
import { ask, pageTitle, type ReadPage } from './pages.ts';
import { Slip } from './parts.tsx';

interface Drafted {
  lesson: string;
  same: SharedLesson | null;
  refused: Draft[];
  /** Makes this visitor's yes count once. */
  ticket: string;
  seal: string;
}

export function TeachNext({ kind, page }: { kind: EvidenceKind; page: ReadPage }) {
  const [state, setState] = useState<'idle' | 'writing' | 'drafted' | 'sharing' | 'shared' | 'kept'>('idle');
  const [drafted, setDrafted] = useState<Drafted | null>(null);
  const [error, setError] = useState('');
  const attempt = async (during: typeof state, work: () => Promise<typeof state>, back: typeof state) => {
    setError('');
    setState(during);
    try {
      setState(await work());
    } catch (problem) {
      setError((problem as Error).message);
      setState(back);
    }
  };
  const write = () =>
    attempt(
      'writing',
      async () => {
        const answer = await ask<Drafted>('/api/lesson', { kind, title: pageTitle(page.text), page: page.text });
        setDrafted(answer);
        return 'drafted';
      },
      'idle',
    );
  const share = () =>
    attempt(
      'sharing',
      async () => {
        const { lesson, same, ticket, seal } = drafted as Drafted;
        await ask('/api/lesson/share', { kind, lesson, same: same?.id ?? '', ticket, seal });
        return 'shared';
      },
      'drafted',
    );
  const text = drafted?.same?.text ?? drafted?.lesson ?? '';
  return (
    <section>
      <h2>Leave what you learned for the next patient</h2>
      {!drafted && (
        <>
          <p>
            One sentence about which kind of document worked, and who had it. Names, dates and numbers are refused by
            rule, and you decide whether it is shared.
          </p>
          <button type="button" class="quiet" onClick={write} disabled={state === 'writing'}>
            {state === 'writing' ? 'Writing it…' : 'Write the lesson'}
          </button>
        </>
      )}
      {drafted && text === '' && <p>Every version pointed back to your file, so none was kept.</p>}
      {drafted && text !== '' && (
        <>
          {drafted.refused.length > 0 && (
            <p class="soft small">
              An earlier version was refused, because it contained{' '}
              {drafted.refused[0].leaks.map((leak) => `“${leak.text}”`).join(', ')}.
            </p>
          )}
          {drafted.same && <p>Another patient already left this lesson. Yours would confirm it:</p>}
          <Slip>{text}</Slip>
          <div class="actions">
            {state === 'shared' ? (
              <strong>
                {drafted.same ? 'Confirmed in Meko.' : 'Shared in Meko.'} The next patient’s agents read it from now on.
              </strong>
            ) : state === 'kept' ? (
              <strong>Not shared. Nothing was kept.</strong>
            ) : (
              <>
                <button type="button" class="act" onClick={share} disabled={state === 'sharing'}>
                  {state === 'sharing' ? 'Sharing…' : 'Share it with every patient'}
                </button>
                <button type="button" class="link" onClick={() => setState('kept')}>
                  Don’t share it
                </button>
              </>
            )}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
