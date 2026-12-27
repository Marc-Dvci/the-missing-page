/** One patient's appeal, from the denial to the page that was missing. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { CaseRun, Page } from '../../src/agents/run-log.ts';
import { EVIDENCE } from '../../src/core/evidence.ts';
import { useRun, useTopic } from './data.ts';
import { AlsoWorth, faxNumber, Highlighted, Hole, Loading, percent, Quote, Sheet, Steps, Tally } from './parts.tsx';

type Stage = 'gap' | 'asked' | 'closed' | 'letter';

function OpenPage({ page, index, total }: { page: Page; index: number; total: number }) {
  return (
    <div class="opened">
      <article class="paper" aria-label={page.title}>
        <div class="fax">
          <span>{page.stamp}</span>
          <span>{page.from.toUpperCase()}</span>
          <span>{faxNumber(index, total)}</span>
        </div>
        <pre class="typed">
          <Highlighted text={page.text} quotes={page.proves.map((item) => item.quote)} />
        </pre>
      </article>
      <div>
        <h3>What this page proves</h3>
        {page.proves.length === 0 ? (
          <p class="soft">Nothing about the patient’s health. It counts as no evidence.</p>
        ) : (
          <ul class="facts">
            {page.proves.map((item) => (
              <li key={item.kind}>
                <strong>{EVIDENCE[item.kind].label}</strong>
                <br />
                <span class="soft">{item.detail}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Why({ run }: { run: CaseRun }) {
  const topic = useTopic(run.topic);
  if (!topic.value) return <Loading error={topic.error} />;
  const { lost, won, kinds, name } = topic.value;
  const facts = kinds.find((item) => item.kind === run.gap.kind);
  if (!facts) return null;
  return (
    <section>
      <h2>Why this page</h2>
      <div class="why">
        <div>
          <p>
            <strong>
              {facts.lostWithout} of the {lost} lost appeals for {name}
            </strong>{' '}
            had the same hole. The independent reviewer wrote that the file did not show it.
          </p>
          <Tally gone={facts.lostWithout} total={lost} />
          <p class="soft">
            Reviewers pointed to it in {percent(facts.wonShown, won)} of the {won} appeals that won, and in{' '}
            {percent(facts.lostShown, lost)} of those that lost.
          </p>
        </div>
        <div>
          {run.gap.precedents.slice(0, 2).map((item) => (
            <Quote key={item.id} text={item.quote} id={item.id} year={item.year} about={item.condition} />
          ))}
          <AlsoWorth rest={run.before.slice(1, 3)} />
        </div>
      </div>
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
      <ol>
        {run.letter.map((sentence) => (
          <li key={sentence.text}>
            <span class="typed">{sentence.text}</span>
            <span class="sources">{sentence.sources.map(title).join(', ')}</span>
          </li>
        ))}
      </ol>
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
        <p>Each step is a turn in Meko, with its reason, its sources and its cost.</p>
        <Steps steps={run.steps} />
      </section>
    </>
  );
}
