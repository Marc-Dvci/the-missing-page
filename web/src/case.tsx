/** One patient's appeal, from the denial to the page that was missing, as the agents ran it on Meko. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CaseRun, Step } from '../../src/agents/run-log.ts';
import { EVIDENCE } from '../../src/core/evidence.ts';
import { useRun } from './data.ts';
import { LetterText, Refused } from './letter.tsx';
import { Hole, inline, Loading, OpenPage, Pair, Sheet, Slip, Steps, Tally } from './parts.tsx';

type Stage = 'gap' | 'asked' | 'closed' | 'letter' | 'shared';

function Why({ run }: { run: CaseRun }) {
  const { lost, lostWithout, named, term, kind, lostLikeThis, wonLikeThis } = run.gap;
  const first = run.person.split(' ')[0];
  return (
    <section>
      <h2>Why this document</h2>
      <p>
        Of the {lost} lost appeals for {run.topicName}, <strong>{lostWithout} had the same hole</strong>: the
        independent reviewer wrote that the file did not show {EVIDENCE[kind].label.toLowerCase()}.
        {named > 0 && ` ${named} of them named ${term}.`}
      </p>
      <Tally gone={lostWithout} total={lost} />
      <h3 style="margin-top:34px">The two decisions closest to {first}’s file</h3>
      <Pair lost={lostLikeThis[0]} won={wonLikeThis[0]} />
    </section>
  );
}

function Letter({ run }: { run: CaseRun }) {
  const place = useRef<HTMLElement>(null);
  useEffect(() => place.current?.scrollIntoView({ block: 'start' }), []);
  const title = (id: string): string => run.pages.find((page) => page.id === id)?.title ?? `Decision ${id}`;
  return (
    <section class="letter" ref={place}>
      <h2>The appeal letter</h2>
      <p>
        Each sentence quotes the page or the decision it stands on. Plain code refuses a sentence whose words or numbers
        are not there, and a second reader refuses what the source doesn’t say.
      </p>
      <LetterText letter={run.letter} nameOf={title} />
      <Refused refused={run.refused} />
    </section>
  );
}

function Lesson({
  run,
  shared,
  share,
  next,
}: {
  run: CaseRun;
  shared: boolean;
  share: () => void;
  next: { label: string; go: () => void } | null;
}) {
  const { drafts, text, confirms } = run.lesson;
  if (!run.lesson.shared) return null;
  const refused = drafts.filter((draft) => draft.leaks.length > 0);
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
      {confirms && <p>The shared memory already had this lesson, so this case confirms it.</p>}
      <Slip>{confirms?.text ?? text}</Slip>
      <div class="actions">
        {shared ? (
          <>
            <strong>{confirms ? 'Confirmed for every patient.' : 'Shared with every patient.'}</strong>
            {next && (
              <button type="button" class="act" onClick={next.go}>
                {next.label}
              </button>
            )}
          </>
        ) : (
          <button type="button" class="act" onClick={share}>
            {confirms ? 'Confirm this lesson' : 'Share this lesson'}
          </button>
        )}
      </div>
    </section>
  );
}

/** Which of the recorded steps have happened at each stage of the story. */
function stepsAt(steps: Step[], stage: Stage): Step[] {
  const order: Stage[] = ['gap', 'asked', 'closed', 'letter', 'shared'];
  const ends = { gap: 3, asked: 3, closed: 5, letter: 6, shared: 7 };
  return order.includes(stage) ? steps.slice(0, ends[stage]) : steps;
}

const day = (when: string): string =>
  new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

export function CaseScreen({ id, next }: { id: string; next: { label: string; go: () => void } | null }) {
  const { value: run, error } = useRun(id);
  const [stage, setStage] = useState<Stage>('gap');
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    setStage('gap');
    setOpen(null);
  }, [id]);

  useEffect(() => {
    if (stage !== 'asked') return;
    const timer = setTimeout(() => setStage('closed'), 2200);
    return () => clearTimeout(timer);
  }, [stage]);

  if (!run) return <Loading error={error} />;
  const first = run.person.split(' ')[0];
  const added = run.pages.find((page) => page.added);
  const total = run.pages.length;
  const complete = stage !== 'gap' && stage !== 'asked';
  const pages = run.pages.filter((page) => complete || !page.added);
  const opened = pages.findIndex((page) => page.id === open);
  const label = EVIDENCE[run.gap.kind].label;
  const clinic = run.steps.find((step) => step.agent === 'clinic');

  return (
    <>
      <h1>{complete ? `${first}’s file is complete.` : `One document is missing from ${first}’s appeal.`}</h1>
      {complete ? (
        <p class="lead">
          {added?.title} from {added?.from} shows what the reviewer will look for: “
          {inline(added?.proves.find((item) => item.kind === run.gap.kind)?.quote)}”.
        </p>
      ) : (
        <p class="lead">
          {run.plan} refused {run.request} and only said the criteria were not met. Compared with {run.topicName}{' '}
          appeals decided before, the file lacks <strong>{label.toLowerCase()}</strong>
          {run.gap.term && (
            <>
              , above all <strong>{run.gap.term}</strong>
            </>
          )}
          .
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
            Asking the clinic…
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
        <a class="soft small" href={`#/check/${id}`}>
          Recorded on {day(run.ranAt)}. Run {first}’s file live
        </a>
      </div>

      <section class="desk" aria-label={`${first}’s file`}>
        <div class="pages" style={`--pages:${total}`}>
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
                {clinic?.summary}
              </div>
            )}
          </div>
          {complete && (
            <p class="soft small" style="margin-top:14px">
              The clinic’s agent received this message{run.helpedBy.length > 0 && ', the lesson below'} and nothing
              else. When it tried to open {first}’s file, it was refused.
            </p>
          )}
        </section>
      )}

      {run.helpedBy.length > 0 && (
        <section>
          <h2>Helped by an earlier patient</h2>
          {run.helpedBy.map((lesson) => (
            <Slip key={lesson.id}>{lesson.text}</Slip>
          ))}
          <p class="soft small" style="margin-top:12px">
            {first} never meets that patient, and the lesson says nothing about them. It went to the clinic with the
            request
            {run.searches[0] && `, whose agent searched first for “${run.searches[0].words}”`}.
          </p>
        </section>
      )}

      {(stage === 'letter' || stage === 'shared') && (
        <>
          <Letter run={run} />
          <Lesson run={run} shared={stage === 'shared'} share={() => setStage('shared')} next={next} />
        </>
      )}
      <Why run={run} />
      <section>
        <h2>What the agents did</h2>
        <p>
          Each step is a turn in Meko, with its reason, its sources and its cost. Open one to read its decision trace.
        </p>
        <Steps steps={stepsAt(run.steps, stage)} person={first} />
      </section>
    </>
  );
}
