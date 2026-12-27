/** How often the memory names the missing page, as the archive grows. One line, two reference levels, a readout. */
import { useState } from 'preact/hooks';
import type { Evaluation } from './data.ts';
import { count } from './parts.tsx';

const W = 760;
const H = 360;
const LEFT = 46;
const RIGHT = 214;
const TOP = 18;
const BOTTOM = 40;

export function LearningChart({ evaluation }: { evaluation: Evaluation }) {
  const [at, setAt] = useState<number | null>(null);
  const { curve, habit, modelAlone } = evaluation;
  const top = 0.8;
  const years = curve.map((point) => point.year);
  const x = (year: number) => LEFT + ((year - years[0]) / (years[years.length - 1] - years[0])) * (W - LEFT - RIGHT);
  const y = (value: number) => H - BOTTOM - (value / top) * (H - TOP - BOTTOM);
  const path = curve
    .map((point, index) => `${index ? 'L' : 'M'}${x(point.year).toFixed(1)} ${y(point.firstThree).toFixed(1)}`)
    .join('');
  const last = curve[curve.length - 1];
  const levels = [
    { label: 'Always naming the', second: 'most common gap', value: habit.firstThree },
    ...(modelAlone
      ? [{ label: `${modelAlone.model} without`, second: 'the shared memory', value: modelAlone.firstThree }]
      : []),
  ];
  // The three labels sit beside their lines, at least 40 units apart.
  const placed = [
    { key: 'memory', at: y(last.firstThree) },
    ...levels.map((level) => ({ key: level.label, at: y(level.value) })),
  ].sort((a, b) => a.at - b.at);
  const middle = placed[Math.floor(placed.length / 2)].at;
  const labelAt = (key: string): number => {
    const index = placed.findIndex((label) => label.key === key);
    return middle + (index - Math.floor(placed.length / 2)) * 46;
  };
  const show = (value: number) => `${Math.round(value * 100)}%`;
  const picked = at === null ? null : curve[at];
  const move = (event: PointerEvent) => {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const place = ((event.clientX - box.left) / box.width) * W;
    let near = 0;
    curve.forEach((point, index) => {
      if (Math.abs(x(point.year) - place) < Math.abs(x(curve[near].year) - place)) near = index;
    });
    setAt(near);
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
        aria-label={`The share of appeals where the missing page is among the first three answers rises from ${show(curve[0].firstThree)} with decisions up to ${years[0]} to ${show(last.firstThree)} with decisions up to ${last.year}.`}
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
        {levels.map((level) => (
          <g key={level.label}>
            <line
              x1={LEFT}
              x2={W - RIGHT}
              y1={y(level.value)}
              y2={y(level.value)}
              stroke="#59616d"
              stroke-width="1.6"
              stroke-dasharray="5 4"
            />
            <path
              d={`M${W - RIGHT + 2} ${y(level.value)}L${W - RIGHT + 12} ${labelAt(level.label)}`}
              stroke="#8a929e"
              fill="none"
            />
            <text x={W - RIGHT + 18} y={labelAt(level.label) - 3} font-size="14.5" fill="#59616d">
              {level.label}
              <tspan x={W - RIGHT + 18} dy="17">
                {level.second}: {show(level.value)}
              </tspan>
            </text>
          </g>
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
        <path
          d={`M${W - RIGHT + 8} ${y(last.firstThree)}L${W - RIGHT + 14} ${labelAt('memory')}`}
          stroke="#1b4fd6"
          fill="none"
        />
        <text x={W - RIGHT + 18} y={labelAt('memory') - 3} font-size="15.5" font-weight="700" fill="#14171c">
          With the shared
          <tspan x={W - RIGHT + 18} dy="18">
            memory: {show(last.firstThree)}
          </tspan>
        </text>
      </svg>
      <figcaption class="soft small">
        Share of appeals lost since {evaluation.testFrom} where the page the reviewer asked for is among the first three
        answers, by the last year the memory had read.
      </figcaption>
    </figure>
  );
}
