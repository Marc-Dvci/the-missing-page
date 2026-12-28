/** The test in two pictures: what the memory changes for the same model, and how it grows with the archive. */
import { useState } from 'preact/hooks';
import type { Evaluation, Score } from './data.ts';
import { count } from './parts.tsx';

const show = (value: number) => `${Math.round(value * 100)}%`;

/** One small page per appeal, dark when the right kind of document was among the first three. Real counts, not a scale. */
function Appeals({ label, score, strong }: { label: string; score: Score; strong?: boolean }) {
  const right = Math.round(score.firstThree * score.cases);
  return (
    <figure class="row-of-pages">
      <figcaption>
        <strong>
          {right} of {score.cases}
        </strong>{' '}
        {label}
      </figcaption>
      <div
        class={`tally small${strong ? ' strong' : ''}`}
        role="img"
        aria-label={`${right} of ${score.cases} ${label}`}
      >
        {Array.from({ length: score.cases }, (_, index) => (
          <i key={index} class={index < right ? 'here' : ''} />
        ))}
      </div>
    </figure>
  );
}

export function SameModel({ evaluation }: { evaluation: Evaluation }) {
  return (
    <>
      <Appeals label="with the shared memory in Meko" score={evaluation.withMemory} strong />
      <Appeals label="with the same model and no memory" score={evaluation.alone} />
      <Appeals label="by always naming the three most common gaps" score={evaluation.habit} />
    </>
  );
}

const W = 760;
const H = 300;
const LEFT = 46;
const RIGHT = 60;
const TOP = 18;
const BOTTOM = 40;

export function LearningChart({ evaluation }: { evaluation: Evaluation }) {
  const [at, setAt] = useState<number | null>(null);
  const { curve } = evaluation;
  const years = curve.map((point) => point.year);
  const last = curve[curve.length - 1];
  const x = (year: number) => LEFT + ((year - years[0]) / (last.year - years[0])) * (W - LEFT - RIGHT);
  const y = (value: number) => H - BOTTOM - (value / 0.8) * (H - TOP - BOTTOM);
  const path = curve
    .map((point, index) => `${index ? 'L' : 'M'}${x(point.year).toFixed(1)} ${y(point.firstThree).toFixed(1)}`)
    .join('');
  const picked = at === null ? null : curve[at];
  const move = (event: PointerEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const place = ((event.clientX - box.left) / box.width) * W;
    const distance = (index: number) => Math.abs(x(curve[index].year) - place);
    setAt(curve.reduce((near, _, index) => (distance(index) < distance(near) ? index : near), 0));
  };
  return (
    <figure style="margin:0;max-width:860px">
      <div style="min-height:28px" class="small" aria-live="polite">
        {picked ? (
          <>
            <strong>{show(picked.firstThree)}</strong> with decisions up to {picked.year} ({count(picked.decisions)}{' '}
            decisions)
          </>
        ) : (
          <span class="soft">Move along the line to read each point.</span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        role="img"
        aria-label={`The share of appeals where the missing document is among the first three rises from ${show(curve[0].firstThree)} with decisions up to ${years[0]} to ${show(last.firstThree)} with decisions up to ${last.year}.`}
        onPointerMove={move}
        onPointerLeave={() => setAt(null)}
        style="touch-action:pan-y;display:block"
      >
        {[0, 0.2, 0.4, 0.6, 0.8].map((tick) => (
          <g key={tick}>
            <line x1={LEFT} x2={W - RIGHT} y1={y(tick)} y2={y(tick)} stroke="#e4e7ec" stroke-width="1" />
            <text x={LEFT - 9} y={y(tick) + 5} text-anchor="end" font-size="14" fill="#59616d">
              {show(tick)}
            </text>
          </g>
        ))}
        {curve
          .filter((_, index) => index % 2 === 0)
          .map((point) => (
            <text key={point.year} x={x(point.year)} y={H - 14} text-anchor="middle" font-size="14" fill="#59616d">
              {point.year}
            </text>
          ))}
        {picked && (
          <line x1={x(picked.year)} x2={x(picked.year)} y1={TOP} y2={H - BOTTOM} stroke="#8a929e" stroke-width="1" />
        )}
        <path d={path} fill="none" stroke="#1b4fd6" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
        {curve.map((point, index) => (
          <circle
            key={point.year}
            cx={x(point.year)}
            cy={y(point.firstThree)}
            r={at === index ? 6.5 : 4.5}
            fill="#1b4fd6"
            stroke="#fff"
            stroke-width="2"
          />
        ))}
        {[curve[0], last].map((point) => (
          <text
            key={point.year}
            x={x(point.year) + (point === last ? 12 : 0)}
            y={y(point.firstThree) + (point === last ? 5 : -14)}
            font-size="16"
            font-weight="700"
            fill="#14171c"
          >
            {show(point.firstThree)}
          </text>
        ))}
      </svg>
      <figcaption class="soft small">
        Share of the {count(evaluation.cases)} appeals where the kind of document the reviewer missed is among the first
        three counted, by the last year the archive had read.
      </figcaption>
    </figure>
  );
}
