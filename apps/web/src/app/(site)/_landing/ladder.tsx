import type { CSSProperties } from 'react';
import { NUMBERS } from '../../../data/numbers';
import { one, times, whole } from '../../../lib/site/format';

const { methods: m, goal } = NUMBERS.benchmark;

interface Rung {
  key: string;
  value: number;
  shown: string;
  against: string;
  name: string;
  note: string;
  kind?: 'base' | 'claim-r' | 'typed';
}

const RUNGS: Rung[] = [
  {
    key: 'rowcol',
    value: m.rowcol.mean,
    shown: whole(m.rowcol.mean),
    against: 'today',
    name: 'Row-column scanning',
    note: 'what switch devices do now',
    kind: 'base',
  },
  {
    key: 'nogoal',
    value: m.noGoal.mean,
    shown: whole(m.noGoal.mean),
    against: `${times(m.noGoal.timesFewer)} fewer`,
    name: 'Halfnod, no goal',
    note: 'page cues only',
  },
  {
    key: 'spoken',
    value: m.spoken.mean,
    shown: whole(m.spoken.mean),
    against: `${times(m.spoken.timesFewer)} fewer`,
    name: 'Goal spoken once',
    note: `${goal.spokenSteps} steps to say it`,
    kind: 'claim-r',
  },
  {
    key: 'full',
    value: m.full.mean,
    shown: one(m.full.mean),
    against: `${times(m.full.timesFewer)} fewer`,
    name: 'Full sentence known',
    note: 'upper bound, the task for free',
  },
  {
    key: 'typed',
    value: m.typed.mean,
    shown: whole(m.typed.mean),
    against: 'worse',
    name: 'Goal typed first',
    note: `typing it costs ~${whole(goal.typedSteps)} steps`,
    kind: 'typed',
  },
];

const HEIGHT = 480;
const FLOOR = 150;
const SCALE = 320;
const MAX = Math.max(...RUNGS.map((r) => r.value));
const WIDTH = 1000 / RUNGS.length;
/** Height of a tread: more steps, higher up. */
const y = (v: number): number => Math.round((HEIGHT - (FLOOR + (v / MAX) * SCALE)) * 10) / 10;

const down = RUNGS.slice(0, 4);
const claim = RUNGS.findIndex((r) => r.kind === 'claim-r');
const TREADS = down.map((r, i) => `${i ? 'L' : 'M'}${i * WIDTH},${y(r.value)}L${(i + 1) * WIDTH - 18},${y(r.value)}`).join('');
const UP = `M${4 * WIDTH - 18},${y(down[3].value)}L${4 * WIDTH},${y(down[3].value)}L${4 * WIDTH},${y(MAX)}L${1000 - 18},${y(MAX)}`;
const dashed = { fill: 'none', strokeWidth: 1.5, strokeDasharray: '6 5', vectorEffect: 'non-scaling-stroke' } as const;

/** Steps per task as a staircase: the treads are the measured means, the dashed line is today's scanning. */
export function Ladder() {
  return (
    <div className="ladder reveal" style={{ '--max-v': MAX } as CSSProperties}>
      <svg viewBox={`0 0 1000 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden="true">
        <path d={`M0,${y(RUNGS[0].value)}H1000`} stroke="rgba(233,239,233,.42)" {...dashed} />
        <path d={TREADS} fill="none" stroke="#e9efe9" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <path d={UP} stroke="rgba(233,239,233,.6)" {...dashed} />
        <rect
          x={claim * WIDTH - 6}
          y={y(RUNGS[claim].value) - 7}
          width={WIDTH - 6}
          height="14"
          rx="4"
          fill="none"
          stroke="#4be3b0"
          strokeWidth="3"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <ol role="list" aria-label="Steps per task, from today's standard to Halfnod">
        {RUNGS.map((r, i) => (
          <li
            key={r.key}
            className={r.kind ? `rung ${r.kind}` : 'rung'}
            style={{ '--v': r.value, left: `calc(${i * 20}% + ${r.kind === 'typed' ? 18 : 0}px)`, top: `${y(r.value) + 16}px` } as CSSProperties}
          >
            <div className="v">{r.shown}</div>
            <div className={r.kind === 'typed' ? 'x worse' : 'x'}>{r.against}</div>
            <div className="nm">
              {r.name}
              <small>{r.note}</small>
            </div>
            <span className="tread" />
            {r.kind === 'claim-r' ? <span className="mark">What we claim</span> : null}
          </li>
        ))}
      </ol>
    </div>
  );
}
