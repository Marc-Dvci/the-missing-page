/** Small pieces used on several screens. */
import { type ComponentChildren, Fragment } from 'preact';
import { useState } from 'preact/hooks';
import type { Call, Page, Precedent, Step } from '../../src/agents/run-log.ts';
import { EVIDENCE, type EvidenceKind } from '../../src/core/evidence.ts';
import type { Suggestion } from '../../src/core/gap.ts';
import { normalise } from '../../src/core/text.ts';
import { useDecision } from './data.ts';

export const percent = (part: number, whole: number): string => (whole ? `${Math.round((100 * part) / whole)}%` : '0%');

export const count = (value: number): string => value.toLocaleString('en-US');

/** Where the state publishes every decision. */
export const DECISION_SEARCH = 'https://data.ca.gov/dataset/independent-medical-review-imr-determinations-trend';

export function Loading({ error }: { error: string | null }) {
  return error ? (
    <p role="alert">This part did not load. Reload the page to try again.</p>
  ) : (
    <p class="soft">Opening the file…</p>
  );
}

/** The whole decision, opened under the quote, with the quoted words highlighted. */
function DecisionText({ id, quote }: { id: string; quote: string }) {
  const { value, error } = useDecision(id);
  if (!value) return <Loading error={error} />;
  return (
    <p class="ruling">
      <Highlighted text={value} quotes={[quote]} />
    </p>
  );
}

/** "Decision MN19-30486 (2019, coronary artery disease)", which opens to the reviewer's full text. */
function Source({ id, year, about, quote }: { id: string; year: number; about?: string; quote: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <p class="soft small source">
        The reviewer, in{' '}
        <button type="button" class="link" aria-expanded={open} onClick={() => setOpen(!open)}>
          decision {id}
        </button>{' '}
        ({[year, about?.replace(/\s*\(([^)]*)\)/g, ', $1')].filter(Boolean).join(', ')})
      </p>
      {open && <DecisionText id={id} quote={quote} />}
    </>
  );
}

/** A quote that starts in the middle of a sentence says so. */
const opening = (quote: string): string => (/^[a-z]/.test(quote) ? `…${quote}` : quote);

/** The reviewer's words, with the decision they come from. */
export function Quote({ text, id, year, about }: { text: string; id: string; year: number; about?: string }) {
  return (
    <figure class="quote">
      <blockquote>“{opening(text)}”</blockquote>
      <figcaption>
        <Source id={id} year={year} about={about} quote={text} />
      </figcaption>
    </figure>
  );
}

type Told = Pick<Precedent, 'id' | 'year' | 'condition' | 'quote' | 'won'>;

/** Two real files like the patient's, side by side: the same treatment, without the page and with it. */
export function Pair({ lost, won }: { lost?: Told; won?: Told }) {
  return (
    <div class="pair">
      {[lost, won].map(
        (item) =>
          item && (
            <figure key={item.id} class={item.won ? 'won' : 'lost'}>
              <figcaption>
                <strong>{item.won ? 'Won. The file showed it.' : 'Lost. The file did not show it.'}</strong>
              </figcaption>
              <blockquote>“{opening(item.quote)}”</blockquote>
              <div>
                <Source id={item.id} year={item.year} about={item.condition} quote={item.quote} />
              </div>
            </figure>
          ),
      )}
    </div>
  );
}

/** One small page per lost appeal; the highlighted ones lacked the document. */
export function Tally({ gone, total }: { gone: number; total: number }) {
  const scale = total > 220 ? Math.ceil(total / 200) : 1;
  const all = Math.round(total / scale);
  const missing = Math.round(gone / scale);
  return (
    <>
      <div class="tally" role="img" aria-label={`${gone} of ${total} lost appeals lacked this page`}>
        {Array.from({ length: all }, (_, index) => (
          <i key={index} class={index < missing ? 'gone' : ''} />
        ))}
      </div>
      {scale > 1 && <p class="soft">Each mark stands for {scale} lost appeals.</p>}
    </>
  );
}

/** The next pages worth adding, in the order lost appeals suggest. */
export function AlsoWorth({ rest }: { rest: Suggestion[] }) {
  return (
    <>
      <h3 style="margin-top:26px">Then check these two</h3>
      <ul class="facts">
        {rest.map(({ kind, share }) => (
          <li key={kind}>
            <strong>{EVIDENCE[kind].label}</strong>
            <br />
            <span class="soft">
              Ask for {EVIDENCE[kind].ask}. Named as missing in about {Math.max(1, Math.round(share * 100))} of 100 lost
              appeals like this one.
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** A table that scrolls sideways on a narrow screen, also from the keyboard. */
export function Table({ label, children }: { label: string; children: ComponentChildren }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling region has to be reachable with the keyboard
    <section class="table-wrap" aria-label={label} tabIndex={0}>
      {children}
    </section>
  );
}

/** A typed slip of paper, for a lesson or a message. */
export function Slip({ children }: { children: ComponentChildren }) {
  return (
    <div class="paper slip">
      <p class="typed">{children}</p>
    </div>
  );
}

/** A quote inside a sentence, without its own full stop. */
export const inline = (quote = ''): string => quote.replace(/[.,;]+$/, '');

/** Marks the quoted words inside a page, whatever the typography. */
export function Highlighted({ text, quotes }: { text: string; quotes: string[] }) {
  const ranges: [number, number][] = [];
  for (const quote of quotes) {
    const words = normalise(quote).split(' ');
    const pattern = words
      .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[^a-z0-9%.]*\\.?[^a-z0-9%.]*');
    const match = new RegExp(pattern, 'i').exec(text);
    if (match) ranges.push([match.index, match.index + match[0].length]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const parts: ComponentChildren[] = [];
  let at = 0;
  for (const [start, end] of ranges) {
    if (start < at) continue;
    parts.push(text.slice(at, start), <mark>{text.slice(start, end)}</mark>);
    at = end;
  }
  parts.push(text.slice(at));
  return <>{parts}</>;
}

export function faxNumber(index: number, total: number): string {
  return `P. ${String(index + 1).padStart(2, '0')}/${String(total).padStart(2, '0')}`;
}

/** One page at reading size, with the words that count highlighted, and what they prove. */
export function OpenPage({
  page,
  asks = [],
  index,
  total,
}: {
  page: Omit<Page, 'id'>;
  /** What the plan's letter itself asks for. */
  asks?: { kind: EvidenceKind; quote: string }[];
  index: number;
  total: number;
}) {
  return (
    <div class="opened">
      <article class="paper" aria-label={page.title}>
        <div class="fax">
          <span>{page.stamp}</span>
          <span>{page.from.toUpperCase()}</span>
          <span>{faxNumber(index, total)}</span>
        </div>
        <pre class="typed">
          <Highlighted text={page.text} quotes={[...page.proves, ...asks].map((item) => item.quote)} />
        </pre>
      </article>
      <div>
        <h3>What this page proves</h3>
        {page.proves.length === 0 ? (
          <p class="soft">
            {asks.length > 0
              ? `Nothing about the patient’s health. It asks for ${asks.map((item) => EVIDENCE[item.kind].label.toLowerCase()).join(', and ')}.`
              : 'Nothing about the patient’s health. It counts as no evidence.'}
          </p>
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

export function Sheet({
  page,
  index,
  total,
  open,
  onOpen,
  fresh,
  quotes = [],
}: {
  page: Pick<Page, 'title' | 'stamp' | 'text'>;
  index: number;
  total: number;
  open: boolean;
  onOpen: () => void;
  fresh?: boolean;
  /** Words to highlight on the small page. */
  quotes?: string[];
}) {
  return (
    <button
      type="button"
      class={`sheet${fresh ? ' arrive' : ''}${quotes.length > 0 ? ' found' : ''}`}
      aria-expanded={open}
      onClick={onOpen}
    >
      <span class="fax" aria-hidden="true">
        <span>{page.stamp.replace(/ \d\d:\d\d$/, '')}</span>
        <span>{faxNumber(index, total)}</span>
      </span>
      <span class="typed" aria-hidden="true" style="display:block">
        <Highlighted text={page.text} quotes={quotes} />
      </span>
      <span class="name">
        <span>{page.title}</span>
      </span>
    </button>
  );
}

export function Hole({ label, index, total }: { label: string; index: number; total: number }) {
  return (
    <div class="hole">
      <span class="fax">{faxNumber(index, total)}</span>
      <strong>{label}</strong>
      <span class="small">Not in the file</span>
    </div>
  );
}

const AGENT: Record<Step['agent'], string> = {
  reader: 'Reader',
  librarian: 'Librarian',
  examiner: 'Examiner',
  clinic: 'Clinic',
  writer: 'Writer',
  learner: 'Learner',
};

const packName = (pack: Call['pack'], person: string): string =>
  ({ decisions: 'Appeal decisions', patient: `${person}’s file`, clinic: 'The clinic’s charts' })[pack];

/** The same calls on one line, with how Meko graded each search. */
function Tools({ calls, person }: { calls: Call[]; person: string }) {
  const groups = new Map<string, { times: number; bands: string[] }>();
  for (const call of calls) {
    const name = call.tool === 'sql' ? 'SQL · YugabyteDB' : `${call.tool} · ${packName(call.pack, person)}`;
    const group = groups.get(name) ?? { times: 0, bands: [] };
    group.times += 1;
    if (call.quality) group.bands.push(call.quality);
    groups.set(name, group);
  }
  return (
    <>
      {[...groups].map(([name, { times, bands }]) => (
        <div key={name}>
          <code>{name}</code>
          {times > 1 ? ` × ${times}` : ''}
          {bands.map((band, at) => (
            <span key={at} class={`band ${band}`}>
              {' '}
              {band}
            </span>
          ))}
        </div>
      ))}
    </>
  );
}

export const seconds = (ms: number): string => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

/** A statement as it ran. The box scrolls, so the keyboard has to reach it. */
export const Sql = ({ purpose, text }: { purpose: string; text: string }) => (
  // biome-ignore lint/a11y/noNoninteractiveTabindex: a box that scrolls takes the focus, or its end cannot be read
  <section class="sql" aria-label={`SQL: ${purpose}`} tabIndex={0}>
    {text}
  </section>
);

/** Meko's own record of a step, and any statement the agent ran on the archive. */
function Trace({ step }: { step: Step }) {
  const { recorded, trace, calls } = step;
  const statements = calls.flatMap((call) => call.statement ?? []);
  return (
    <div class="trace">
      <div>
        {recorded && recorded.plan.length > 0 && (
          <>
            <h3>Its plan</h3>
            <ol>
              {recorded.plan.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ol>
          </>
        )}
        {recorded && recorded.found.length > 0 && (
          <>
            <h3>What its searches found</h3>
            <ul class="facts">
              {recorded.found.slice(0, 5).map((item) => (
                <li key={item.document}>
                  <code>{item.document}</code> <span class="soft">match {item.score.toFixed(2)}</span>
                </li>
              ))}
            </ul>
          </>
        )}
        {recorded && (
          <p class="soft small">
            {recorded.queries > 0 &&
              `To answer, Meko ran ${recorded.queries} statements on YugabyteDB in ${seconds(recorded.queryMs)}. `}
            Trace {trace?.conversation.slice(0, 8)}, turn {trace?.message.slice(0, 8)}.
          </p>
        )}
      </div>
      <div>
        {statements.map((statement) => (
          <div key={statement.purpose}>
            <h3>
              SQL: {statement.purpose}{' '}
              <span class="soft">
                {statement.rows} {statement.rows === 1 ? 'row' : 'rows'}, {seconds(statement.ms)}
              </span>
            </h3>
            <Sql purpose={statement.purpose} text={statement.text} />
          </div>
        ))}
        {statements.length === 0 && recorded && (
          <>
            <h3>What Meko logged</h3>
            <ul class="facts">
              {recorded.phases.map((phase, at) => (
                <li key={at}>
                  <code>{phase.name}</code>{' '}
                  <span class="soft">
                    {[phase.detail, phase.ms > 0 && seconds(phase.ms)].filter(Boolean).join(', ')}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

/** Every agent step as Meko recorded it. A row opens to its decision trace. */
export function Steps({ steps, person }: { steps: Step[]; person: string }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Table label="What each agent did">
      <table class="steps">
        <thead>
          <tr>
            <th>Agent</th>
            <th>What it did, and why</th>
            <th>What it used</th>
            <th class="num">Tokens</th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step, index) => (
            <Fragment key={index}>
              <tr class="pick" onClick={() => setOpen(open === index ? null : index)}>
                <td>
                  <button type="button" class="link" aria-expanded={open === index}>
                    {AGENT[step.agent]}
                  </button>
                </td>
                <td>
                  {step.summary}
                  <br />
                  <span class="soft">{step.reasoning}</span>
                </td>
                <td>
                  <Tools calls={step.calls} person={person} />
                </td>
                <td class="num">{count(step.tokens.input + step.tokens.output)}</td>
              </tr>
              {open === index && (
                <tr class="row-open">
                  <td colSpan={4}>
                    <Trace step={step} />
                  </td>
                </tr>
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </Table>
  );
}
