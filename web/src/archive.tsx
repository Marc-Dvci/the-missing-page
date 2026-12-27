/** Every treatment in the archive, with the page most often missing when patients lost. */
import { Fragment } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { EVIDENCE } from '../../src/core/evidence.ts';
import { missingPages } from '../../src/core/gap.ts';
import { findTopics } from './check.tsx';
import { useArchive, useTopic } from './data.ts';
import { count, DECISION_SEARCH, Loading, percent, Quote, Table } from './parts.tsx';

function Detail({ id }: { id: string }) {
  const { value: topic, error } = useTopic(id);
  if (!topic) return <Loading error={error} />;
  const missing = topic.kinds.filter((kind) => kind.lostWithout > 0).slice(0, 3);
  return (
    <div class="why">
      {missing.map(({ kind, lostWithout, gaps }) => (
        <div key={kind}>
          <h3>
            {EVIDENCE[kind].label}: missing in {lostWithout} of {topic.lost}
          </h3>
          {gaps.slice(0, 2).map((item) => (
            <Quote key={item.id} text={item.quote} id={item.id} year={item.year} about={item.condition} />
          ))}
        </div>
      ))}
      {missing.length === 0 && <p>No reviewer named a missing document for this treatment.</p>}
    </div>
  );
}

export function ArchiveScreen() {
  const { value: file, error } = useArchive();
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const rows = useMemo(() => {
    if (!file) return [];
    const { archive } = file;
    return [...archive.map.topics.values()]
      .filter((topic) => topic.parent !== null)
      .map((topic) => {
        const counted = archive.counts.get(topic.id);
        const { won = 0, lost = 0 } = counted ?? {};
        const kind = missingPages(archive, topic.id, [])[0].kind;
        return { topic, won, lost, kind, share: counted ? counted.kinds[kind].lostWithout / Math.max(1, lost) : 0 };
      })
      .sort((a, b) => b.won + b.lost - (a.won + a.lost));
  }, [file]);
  if (!file) return <Loading error={error} />;
  const wanted = filter.trim();
  const named = new Set(findTopics(file, filter, rows.length).map((topic) => topic.id));
  const found = wanted.length < 2 ? rows : rows.filter(({ topic }) => named.has(topic.id));
  const visible = all || wanted ? found : found.slice(0, 40);
  const { source } = file;
  const { recent } = source;
  return (
    <>
      <h1>What decided {count(source.decisions)} appeals.</h1>
      <p class="lead">
        In California, a patient whose health plan refuses a treatment can ask an independent doctor to decide, and the
        state publishes each decision. In {count(recent.withGap)} of the {count(recent.lost)} appeals lost since{' '}
        {recent.from}, the reviewer said that the file did not show something it needed. A document could have answered{' '}
        {count(recent.fixable)} of them.
      </p>
      <div style="max-width:460px;margin:28px 0 18px">
        <input
          class="field"
          type="search"
          aria-label="Filter treatments"
          placeholder="Filter by treatment"
          value={filter}
          onInput={(event) => setFilter(event.currentTarget.value)}
        />
      </div>
      <Table label="Every treatment in the archive">
        <table class="steps">
          <thead>
            <tr>
              <th>Treatment</th>
              <th class="num">Appeals</th>
              <th class="num">Won</th>
              <th>Most often missing</th>
              <th class="num">In lost files</th>
            </tr>
          </thead>
          <tbody>
            {visible.map(({ topic, won, lost, kind, share }) => (
              <Fragment key={topic.id}>
                <tr class="pick" onClick={() => setOpen(open === topic.id ? null : topic.id)}>
                  <td>
                    <button type="button" class="link" aria-expanded={open === topic.id}>
                      {topic.name}
                    </button>
                  </td>
                  <td class="num">{count(won + lost)}</td>
                  <td class="num">{percent(won, won + lost)}</td>
                  <td>{EVIDENCE[kind].label}</td>
                  <td class="num">{Math.round(share * 100)}%</td>
                </tr>
                {open === topic.id && (
                  <tr class="row-open">
                    <td colSpan={5}>
                      <Detail id={topic.id} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </Table>
      {!all && !wanted && found.length > visible.length && (
        <div class="actions">
          <button type="button" class="quiet" onClick={() => setAll(true)}>
            Show all {found.length} treatments
          </button>
        </div>
      )}
      <p class="soft small" style="margin-top:26px">
        Decisions published by the <a href={DECISION_SEARCH}>California Department of Managed Health Care</a>,{' '}
        {source.years[0]} to {source.years[1]}.
      </p>
    </>
  );
}
