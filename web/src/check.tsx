/** Anyone can check a denial: choose the treatment, tick what the file already shows. Runs in the browser. */
import { useMemo, useState } from 'preact/hooks';
import { EVIDENCE, EVIDENCE_KINDS, type EvidenceKind, MEDICINE_KINDS } from '../../src/core/evidence.ts';
import { missingPages } from '../../src/core/gap.ts';
import { type Topic, treatmentNames } from '../../src/core/topics.ts';
import { type ArchiveFile, useArchive, useTopic } from './data.ts';
import { AlsoWorth, count, Hole, Loading, percent, Quote, Tally } from './parts.tsx';

/** Topics whose name or spelling contains what was typed, the most decided first. */
export function findTopics(file: ArchiveFile, typed: string): (Topic & { decided: number })[] {
  const wanted = typed.toLowerCase().trim();
  if (wanted.length < 2) return [];
  const names = [wanted, ...treatmentNames(typed)];
  return [...file.archive.map.topics.values()]
    .filter((topic) =>
      names.some((name) => [topic.name.toLowerCase(), ...topic.names].some((spelling) => spelling.includes(name))),
    )
    .map((topic) => {
      const { won = 0, lost = 0 } = file.archive.counts.get(topic.id) ?? {};
      return { ...topic, decided: won + lost };
    })
    .sort((a, b) => Number(b.parent !== null) - Number(a.parent !== null) || b.decided - a.decided)
    .slice(0, 7);
}

function Answer({ file, topicId, shown }: { file: ArchiveFile; topicId: string; shown: ReadonlySet<EvidenceKind> }) {
  const topic = useTopic(topicId);
  const [copied, setCopied] = useState(false);
  const [best, ...others] = missingPages(file.archive, topicId, shown);
  if (!topic.value) return <Loading error={topic.error} />;
  if (!best) return <p>Your file already shows every kind of evidence reviewers look for.</p>;
  const { kind } = best;
  const { name, lost, won, kinds } = topic.value;
  const facts = kinds.find((item) => item.kind === kind);
  const ask = `Please send me ${EVIDENCE[kind].ask}. I need it to appeal the denial of ${name}.`;
  return (
    <div class="result" aria-live="polite">
      <div class="answer">
        <Hole label={EVIDENCE[kind].label} index={shown.size + 1} total={shown.size + 2} />
        <div>
          <h2 style="margin-top:0">Add this page first: {EVIDENCE[kind].label.toLowerCase()}</h2>
          {facts && facts.lostWithout > 0 ? (
            <>
              <p>
                It was missing in {facts.lostWithout} of the {lost} lost appeals for {name}. Reviewers cited it in{' '}
                {percent(facts.wonShown, won)} of the {won} that won.
              </p>
              <Tally gone={facts.lostWithout} total={lost} />
            </>
          ) : (
            <p>{name} has few lost appeals that name a missing document, so this answer leans on similar treatments.</p>
          )}
          <p>
            <strong>Ask {EVIDENCE[kind].from}:</strong> “{ask}”
          </p>
          <div class="actions" style="margin:4px 0 22px">
            <button
              type="button"
              class="act"
              onClick={() => {
                navigator.clipboard?.writeText(ask).catch(() => {});
                setCopied(true);
              }}
            >
              {copied ? 'Copied' : 'Copy the message'}
            </button>
          </div>
          {(facts?.gaps ?? []).slice(0, 2).map((item) => (
            <Quote key={item.id} text={item.quote} id={item.id} year={item.year} about={item.condition} />
          ))}
          {others.length > 0 && <AlsoWorth rest={others.slice(0, 2)} />}
        </div>
      </div>
    </div>
  );
}

export function CheckScreen() {
  const { value: file, error } = useArchive();
  const [typed, setTyped] = useState('');
  const [topicId, setTopicId] = useState<string | null>(null);
  const [shown, setShown] = useState<ReadonlySet<EvidenceKind>>(new Set());
  const found = useMemo(() => (file ? findTopics(file, typed) : []), [file, typed]);
  if (!file) return <Loading error={error} />;
  const chosen = topicId ? file.archive.map.topics.get(topicId) : null;
  const toggle = (kind: EvidenceKind) => {
    const copy = new Set(shown);
    if (!copy.delete(kind)) copy.add(kind);
    setShown(copy);
  };
  return (
    <>
      <h1>Find the missing page in any denial.</h1>
      <p class="lead">
        Type what was refused, then tick what your file already shows. The answer comes from{' '}
        {count(file.source.decisions)} appeals decided by independent doctors in California.
      </p>
      <h2 id="what">What was refused?</h2>
      {chosen ? (
        <p>
          <strong>{chosen.name}</strong>{' '}
          <button type="button" class="link" onClick={() => setTopicId(null)}>
            Change
          </button>
        </p>
      ) : (
        <div style="max-width:620px">
          <input
            class="field"
            type="search"
            aria-labelledby="what"
            placeholder="Zepbound, MRI, residential treatment, Humira…"
            value={typed}
            onInput={(event) => setTyped(event.currentTarget.value)}
          />
          <ul class="suggest">
            {found.map((topic) => (
              <li key={topic.id}>
                <button type="button" onClick={() => setTopicId(topic.id)}>
                  <span>{topic.name}</span>
                  <span class="soft">{count(topic.decided)} appeals</span>
                </button>
              </li>
            ))}
          </ul>
          {typed.trim().length >= 3 && found.length === 0 && (
            <p class="soft">Nothing under that name. Try the generic name, or the type of care.</p>
          )}
        </div>
      )}
      {chosen && topicId && (
        <>
          <h2>What does your file already show?</h2>
          <div class="choices">
            {EVIDENCE_KINDS.filter((kind) => !MEDICINE_KINDS.includes(kind)).map((kind) => (
              <label key={kind}>
                <input type="checkbox" checked={shown.has(kind)} onChange={() => toggle(kind)} />
                <span>{EVIDENCE[kind].label}</span>
              </label>
            ))}
          </div>
          <Answer file={file} topicId={topicId} shown={shown} />
        </>
      )}
    </>
  );
}
