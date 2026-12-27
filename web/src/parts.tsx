/** Small pieces used on several screens. */
import type { ComponentChildren } from 'preact';
import type { MekoCall, Page, Step } from '../../src/agents/run-log.ts';
import { EVIDENCE } from '../../src/core/evidence.ts';
import type { Suggestion } from '../../src/core/gap.ts';
import { normalise } from '../../src/core/text.ts';

export const percent = (part: number, whole: number): string => (whole ? `${Math.round((100 * part) / whole)}%` : '0%');

export const count = (value: number): string => value.toLocaleString('en-US');

/** The public search page where any decision number can be looked up. */
export const DECISION_SEARCH =
  'https://www.dmhc.ca.gov/FileaComplaint/IndependentMedicalReviewandComplaintReports.aspx';

export function Loading({ error }: { error: string | null }) {
  return error ? (
    <p role="alert">This part did not load. Reload the page to try again.</p>
  ) : (
    <p class="soft">Opening the file…</p>
  );
}

/** The reviewer's words, with the decision they come from. */
export function Quote({ text, id, year, about }: { text: string; id: string; year: number; about?: string }) {
  return (
    <figure class="quote">
      <blockquote>“{text}”</blockquote>
      <figcaption class="small soft">
        Reviewer, decision {id}, {year}
        {about ? `, ${about}` : ''}
      </figcaption>
    </figure>
  );
}

/** One small page per lost appeal; the highlighted ones lacked the document. */
export function Tally({ gone, total }: { gone: number; total: number }) {
  const scale = total > 220 ? Math.ceil(total / 200) : 1;
  const all = Math.round(total / scale);
  const missing = Math.round(gone / scale);
  return (
    <div class="tally" role="img" aria-label={`${gone} of ${total} lost appeals lacked this page`}>
      {Array.from({ length: all }, (_, index) => (
        <i key={index} class={index < missing ? 'gone' : ''} />
      ))}
    </div>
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

export function Sheet({
  page,
  index,
  total,
  open,
  onOpen,
  fresh,
}: {
  page: Page;
  index: number;
  total: number;
  open: boolean;
  onOpen: () => void;
  fresh?: boolean;
}) {
  return (
    <button type="button" class={`sheet${fresh ? ' arrive' : ''}`} aria-expanded={open} onClick={onOpen}>
      <span class="fax" aria-hidden="true">
        <span>{page.stamp}</span>
        <span>{faxNumber(index, total)}</span>
      </span>
      <span class="typed" aria-hidden="true" style="display:block">
        {page.text}
      </span>
      <span class="name">{page.title}</span>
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

const PACK: Record<MekoCall['pack'], string> = {
  decisions: 'Appeal decisions',
  patient: 'Ruth’s file',
  'next-patient': 'Daniel’s file',
  clinic: 'Clinic charts',
};

/** Every agent step as Meko recorded it. */
export function Steps({ steps }: { steps: Step[] }) {
  return (
    <div class="table-wrap">
      <table class="steps">
        <thead>
          <tr>
            <th>Agent</th>
            <th>What it did</th>
            <th>In Meko</th>
            <th>Search match</th>
            <th class="num">Tokens</th>
          </tr>
        </thead>
        <tbody>
          {steps.map((step, index) => {
            const tools = new Map<string, number>();
            for (const call of step.calls) {
              const name = `${call.tool} · ${PACK[call.pack]}`;
              tools.set(name, (tools.get(name) ?? 0) + 1);
            }
            const quality = step.calls.flatMap((call) => call.quality ?? []);
            return (
              <tr key={index}>
                <td>
                  <strong>{AGENT[step.agent]}</strong>
                </td>
                <td>
                  {step.summary}
                  <br />
                  <span class="soft">{step.reasoning}</span>
                </td>
                <td>
                  {[...tools].map(([name, times]) => (
                    <div key={name}>
                      <code>{name}</code>
                      {times > 1 ? ` × ${times}` : ''}
                    </div>
                  ))}
                </td>
                <td>
                  {quality.length ? (
                    quality.map((band, at) => (
                      <div key={at} class={`band ${band}`}>
                        {band}
                      </div>
                    ))
                  ) : (
                    <span class="soft">no search</span>
                  )}
                </td>
                <td class="num">{count(step.tokens.input + step.tokens.output)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
