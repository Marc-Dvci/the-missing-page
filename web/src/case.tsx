/** One patient's appeal, from the denial to the page that was missing. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CaseRun } from '../../src/agents/run-log.ts';
import { EVIDENCE } from '../../src/core/evidence.ts';
import { useRun } from './data.ts';
import { LetterText } from './letter.tsx';
import { Hole, Loading, OpenPage, Pair, Sheet, Steps, Tally } from './parts.tsx';

type Stage = 'gap' | 'asked' | 'closed' | 'letter';

function Why({ run }: { run: CaseRun }) {
  const { lost, lostWithout, lostLikeThis, wonLikeThis } = run.gap;
  const first = run.person.split(' ')[0];
  return (
    <section>
      <h2>Why this page</h2>
      <p>
        Of the {lost} lost appeals for {run.topicName}, <strong>{lostWithout} had the same hole</strong>: the
        independent reviewer wrote that the file did not show it.
      </p>
      <Tally gone={lostWithout} total={lost} />
      <h3 style="margin-top:34px">The two decisions closest to {first}’s file</h3>
      <Pair lost={lostLikeThis[0]} won={wonLikeThis[0]} />
    </section>
  );
}

function Letter({ run }: { run: CaseRun }) {
  const title = (id: string): string => run.pages.find((page) => page.id === id)?.title ?? `Decision ${id}`;
  return (
    <section class="letter">
      <h2>The appeal letter</h2>
      <p>
        Each sentence stands on a page of the file or on a real decision. A sentence without a source is refused before
        anyone reads it.
      </p>
      <LetterText letter={run.letter} nameOf={title} />
    </section>
  );
}

function Lesson({ run, next }: { run: CaseRun; next: { label: string; go: () => void } | null }) {
  const [shared, setShared] = useState(false);
  if (!run.lesson.shared) return null;
  const refused = run.lesson.drafts.filter((draft) => draft.leaks.length > 0);
  return (
    <section>
      <h2>What the next patient can learn</h2>
      {refused.length > 0 && (
        <p>
          The first draft was refused, because it contained{' '}
          {refused[0].leaks.map((leak) => `“${leak.text}”`).join(', ')}. Names, dates and numbers never leave a
          patient’s file.
        </p>
      )}
      <div class="paper" style="max-width:760px;padding:22px 26px">
        <p class="typed" style="padding:0;margin:0">
          {run.lesson.text}
        </p>
      </div>
      <div class="actions">
        {shared ? (
          <>
            <strong>Shared with every patient.</strong>
            {next && (
              <button type="button" class="act" onClick={next.go}>
                {next.label}
              </button>
            )}
          </>
        ) : (
          <button type="button" class="act" onClick={() => setShared(true)}>
            Share this lesson
          </button>
        )}
      </div>
    </section>
  );
}

export function CaseScreen({ id, next }: { id: string; next: { label: string; go: () => void } | null }) {
  const { value: run, error } = useRun(id);
  const [stage, setStage] = useState<Stage>('gap');
  const [open, setOpen] = useState<string | null>(null);
  const answer = useRef<HTMLHeadingElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new patient starts from the first stage
  useEffect(() => {
    setStage('gap');
    setOpen(null);
  }, [id]);

  useEffect(() => {
    if (stage !== 'asked') return;
    const timer = setTimeout(() => setStage('closed'), 2600);
    return () => clearTimeout(timer);
  }, [stage]);

  if (!run) return <Loading error={error} />;
  const first = run.person.split(' ')[0];
  const added = run.pages.find((page) => page.added);
  const total = run.pages.length;
  const complete = stage === 'closed' || stage === 'letter';
  const pages = run.pages.filter((page) => complete || !page.added);
  const opened = pages.findIndex((page) => page.id === open);
  const label = EVIDENCE[run.gap.kind].label;

  return (
    <>
      <h1 ref={answer}>{complete ? `${first}’s file is complete.` : `One page is missing from ${first}’s appeal.`}</h1>
      {complete ? (
        <p class="lead">
          {added?.title} from {added?.from} shows what the reviewer will look for: “
          {added?.proves.find((item) => item.kind === run.gap.kind)?.quote}”.
        </p>
      ) : (
        <p class="lead">
          {run.plan} refused {run.request} and only said the criteria were not met. Compared with {run.topicName}{' '}
          appeals decided before, the file lacks one thing: <strong>{label.toLowerCase()}</strong>.
        </p>
      )}
      <div class="actions">
        {stage === 'gap' && (
          <button type="button" class="act" onClick={() => setStage('asked')}>
            Ask {run.clinic} for it
          </button>
        )}
        {stage === 'asked' && (
          <button type="button" class="act" disabled>
            Waiting for the clinic…
          </button>
        )}
        {stage === 'closed' && (
          <button type="button" class="act" onClick={() => setStage('letter')}>
            Write the appeal
          </button>
        )}
        {complete && (
          <button type="button" class="link" onClick={() => setStage('gap')}>
            See the file as it was
          </button>
        )}
      </div>

      <section class="desk" aria-label={`${first}’s file`}>
        <div class="pages">
          {pages.map((page, index) => (
            <Sheet
              key={page.id}
              page={page}
              index={index}
              total={total}
              fresh={page.added}
              quotes={
                page.added ? page.proves.filter((item) => item.kind === run.gap.kind).map((item) => item.quote) : []
              }
              open={open === page.id}
              onOpen={() => setOpen(open === page.id ? null : page.id)}
            />
          ))}
          {!complete && <Hole label={label} index={total - 1} total={total} />}
        </div>
        {opened >= 0 && <OpenPage page={pages[opened]} index={opened} total={total} />}
      </section>

      {stage !== 'gap' && (
        <section>
          <h2>What the clinic was asked</h2>
          <div class="talk" aria-live="polite">
            <div class="bubble mine">
              <small>To {run.clinic}</small>
              {run.request_.text}
            </div>
            {complete && (
              <div class="bubble">
                <small>{run.clinic}</small>
                {run.steps.find((step) => step.agent === 'clinic')?.summary}
              </div>
            )}
          </div>
          {complete && (
            <p class="soft small" style="margin-top:14px">
              The clinic’s agent received this message and nothing else. When it tried to open {first}’s file, it was
              refused.
            </p>
          )}
        </section>
      )}

      {run.helpedBy && (
        <section>
          <h2>Helped by an earlier patient</h2>
          <div class="paper" style="max-width:760px;padding:22px 26px">
            <p class="typed" style="padding:0;margin:0">
              {run.helpedBy.lesson}
            </p>
          </div>
          <p class="soft small" style="margin-top:12px">
            {first} never meets that patient, and the lesson says nothing about them.
          </p>
        </section>
      )}

      {stage === 'letter' && <Letter run={run} />}
      {stage === 'letter' && <Lesson run={run} next={next} />}
      <Why run={run} />
      <section>
        <h2>What the agents did</h2>
        <p>
          Each step is a turn in Meko, with its reason, its sources and its cost. Open one to read its decision trace.
        </p>
        <Steps steps={run.steps} />
      </section>
    </>
  );
}
