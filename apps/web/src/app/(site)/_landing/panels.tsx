'use client';

import { HERO, type Box } from '../../../lib/hero/task';
import { ReplayButton, useSequence } from './sequence';

const first = HERO.steps[0];
const typing = HERO.steps.find((s) => s.op === 'TYPE')!;

// ---------- 01: the goal is said once ----------

const WORDS = HERO.sayGoal.split(' ');
const SAY: { words: number; listening: boolean; text: string; presses: number }[] = [
  { words: 0, listening: false, text: 'Press to speak', presses: 0 },
  { words: 0, listening: true, text: 'Listening. Press to stop.', presses: 1 },
  { words: 2, listening: true, text: 'Listening. Press to stop.', presses: 1 },
  { words: 4, listening: true, text: 'Listening. Press to stop.', presses: 1 },
  { words: WORDS.length, listening: true, text: 'Listening. Press to stop.', presses: 1 },
  { words: WORDS.length, listening: false, text: 'Goal set for the whole task', presses: 2 },
];
const SAY_DELAYS = [700, 500, 500, 600, 900];

export function SayPanel() {
  const seq = useSequence(SAY_DELAYS);
  const s = SAY[seq.state];
  return (
    <div className="panel" ref={seq.host}>
      <div
        className={s.listening ? 'say listening' : 'say'}
        role="img"
        aria-label={`A spoken goal turning into text: ${HERO.sayGoal}. Two presses: one to start listening, one to stop.`}
      >
        <span className="st">
          <span className="dot" />
          {s.text}
        </span>
        <div className="tx">
          {WORDS.map((w, i) => (
            <span key={i} className={i < s.words ? 'w on' : 'w'}>
              {w}{' '}
            </span>
          ))}
        </div>
        <div className="presses">
          <div className={s.presses >= 1 ? 'press on' : 'press'}>
            <b>Press 1</b>start listening
          </div>
          <div className={s.presses >= 2 ? 'press on' : 'press'}>
            <b>Press 2</b>stop, goal set
          </div>
        </div>
      </div>
      <ReplayButton {...seq} picture="a spoken goal turning into text" />
    </div>
  );
}

// ---------- 02: the highlight on the real top of the page, the real scan tree ----------

/** The part of the page shown, in page pixels. */
const VIEW = { x: 200, y: 120, w: 1040, h: 470 };

interface Stop {
  b: Box;
  n: number;
  label: string;
  press: boolean;
  last: boolean;
}
const STOPS: Stop[] = first.reg.say.levels.flatMap((level, li, all) =>
  level.kids.slice(0, level.at + 1).map((kid, i) => ({
    b: kid.b,
    n: kid.n,
    label: kid.l,
    press: i === level.at,
    last: li === all.length - 1 && i === level.at,
  })),
);
const STOP_DELAYS = STOPS.slice(1).map(() => 1000);
const target = first.action.replace('Click ', '');

const PRESS_LABEL =
  `The top of the real ${HERO.website} page, each element boxed and tinted by the model's guess. The highlight lights ` +
  `${STOPS.map((s) => (s.last ? target : `a group of ${s.n} items`)).join(', then ')}. ${STOPS.length} steps, ` +
  `${STOPS.filter((s) => s.press).length} presses; row-column scanning needs ${first.rowcol} steps here.`;

function Ring({ stop }: { stop: Stop }) {
  const [x, y, w, h] = stop.b;
  const top = Math.max(VIEW.y + 6, y);
  const height = Math.min(VIEW.y + VIEW.h - 6, y + h) - top;
  const text = stop.last ? first.action : stop.n > 1 ? `Group · ${stop.n} items` : stop.label;
  const size = 30;
  const tagWidth = text.length * size * 0.56 + 26;
  const inside = top - 56 < VIEW.y + 4;
  const tagY = inside ? top + 10 : top - 56;
  const tagX = Math.min(VIEW.x + VIEW.w - tagWidth - 8, Math.max(VIEW.x + 8, x - 6 + (inside ? 10 : 0)));
  return (
    <g>
      <rect x={x - 6} y={top - 6} width={w + 12} height={height + 12} rx="8" fill={stop.last ? 'rgba(75,227,176,.2)' : 'none'} stroke="#4be3b0" strokeWidth="5" />
      <rect x={x - 2} y={top - 2} width={w + 4} height={height + 4} rx="5" fill="none" stroke="#0b130f" strokeWidth="3" />
      <rect x={tagX} y={tagY} width={tagWidth} height="44" rx="8" fill="#4be3b0" />
      <text x={tagX + 13} y={tagY + 31} fontSize={size} fontWeight="700" fill="#0b130f">
        {text}
      </text>
    </g>
  );
}

export function PressPanel() {
  const seq = useSequence(STOP_DELAYS);
  const stop = STOPS[seq.state];
  const p = first.reg.say.p;
  return (
    <div className="panel mini" ref={seq.host}>
      <svg viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`} role="img" aria-label={PRESS_LABEL}>
        {first.els
          .filter(([, , y, , h]) => y + h >= VIEW.y && y <= VIEW.y + VIEW.h)
          .map(([id, x, y, w, h]) => (
            <rect
              key={id}
              x={x + 0.5}
              y={y + 0.5}
              width={Math.max(1, w - 1)}
              height={Math.max(1, h - 1)}
              rx="3"
              fill={(p[id] ?? 0) > 0.02 ? `rgba(75,227,176,${Math.min(0.5, Math.sqrt(p[id]) * 0.6).toFixed(3)})` : 'none'}
              stroke="rgba(233,239,233,.3)"
              strokeWidth="1.4"
            />
          ))}
        <Ring stop={stop} />
      </svg>
      <p className="cap" aria-hidden="true">
        <b>Step {seq.state + 1}</b> ·{' '}
        {stop.last ? `press: ${target}. Row-column needs ${first.rowcol}.` : stop.press ? `press: into this group of ${stop.n}` : `a group of ${stop.n}, not this one`}
      </p>
      <ReplayButton {...seq} picture="the highlight landing on the real page" />
    </div>
  );
}

// ---------- 03: the value card types the whole word ----------

const DONE_DELAYS = [1300, 140];

export function DonePanel() {
  const seq = useSequence(DONE_DELAYS);
  const { state } = seq;
  const filled = state === 2;
  return (
    <div className="panel" ref={seq.host}>
      <div
        className="done-v"
        role="img"
        aria-label={`The ${typing.field} field. A value card reading ${typing.action} is lit; one press types the whole word into the field.`}
      >
        <div className={filled ? 'fieldbox filled' : 'fieldbox'}>
          <svg width="18" height="18" viewBox="0 0 18 18">
            <circle cx="7.5" cy="7.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M11.8 11.8L16 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          {filled ? (
            <span className={seq.animate ? 'val typing' : 'val'}>
              {[...typing.value].map((c, i) => (
                <span key={i} style={{ animationDelay: `${(i + 1) * 55}ms` }}>
                  {c}
                </span>
              ))}
            </span>
          ) : (
            <span>Where to?</span>
          )}
        </div>
        <div className={filled ? 'cards spent' : 'cards'}>
          <div className={state === 1 ? 'vi lit down' : 'vi lit'}>
            <span className="kind">Value card · one press</span>
            <span>{typing.action}</span>
            <span className="tag-now">Now</span>
          </div>
          <div className="vi">
            <span className="kind">&nbsp;</span>
            <span>Keyboard…</span>
          </div>
        </div>
        <p className="note">
          {state === 1 ? 'Press.' : filled ? `Typed "${typing.value}" in one press. Row-column: ${typing.rcEntry} steps.` : ''}
        </p>
      </div>
      <ReplayButton {...seq} picture="one press typing the whole word" />
    </div>
  );
}

// ---------- 04: a late press still selects what was lit when the finger went down ----------

const ITEMS = ['Hotels', 'Things to Do', 'Vacation Rentals', 'Restaurants'];
const PHONE_DELAYS = [1000, 500, 700, 1100];
/** The lit item, the chosen one, the press on its way (0 to 1, or null), and what the line under the page says. */
const PHONE: { lit: number; chosen: number; pulse: number | null; down: boolean; left: boolean; arrived: boolean }[] = [
  { lit: 2, chosen: -1, pulse: null, down: false, left: false, arrived: false },
  { lit: 3, chosen: -1, pulse: 0.15, down: true, left: true, arrived: false },
  { lit: 3, chosen: -1, pulse: 0.6, down: false, left: true, arrived: false },
  { lit: 0, chosen: -1, pulse: 1, down: false, left: true, arrived: true },
  { lit: 3, chosen: 3, pulse: null, down: false, left: true, arrived: true },
];

function PhoneLine({ state }: { state: number }) {
  switch (state) {
    case 0:
      return (
        <>
          The scan is on <b>Vacation Rentals</b>.
        </>
      );
    case 1:
      return (
        <>
          Now on <b>Restaurants</b>. Your finger goes down.
        </>
      );
    case 2:
      return <>The press is still on its way…</>;
    case 3:
      return (
        <>
          …and the scan has moved on to <b>Hotels</b> when it arrives.
        </>
      );
    default:
      return (
        <>
          Selected: <b>Restaurants</b>, what was lit when your finger went down.
        </>
      );
  }
}

/** `latencyMs` is the measured median, or null while there is none. */
export function PhonePanel({ latencyMs }: { latencyMs: string | null }) {
  const seq = useSequence(PHONE_DELAYS);
  const s = PHONE[seq.state];
  return (
    <div className="panel stage reveal" ref={seq.host}>
      <div
        className="stage-in"
        role="img"
        aria-label={
          `The phone switch screen, connected${latencyMs ? `, ${latencyMs} milliseconds` : ', latency not measured yet'}. A press on the phone travels to the page. ` +
          'The highlight has already moved on to the next item when the press arrives, and Halfnod selects the item that was lit when the finger went down.'
        }
      >
        <div className="handset">
          <div className="bar">
            Connected{' '}
            <span>
              · <span className="ms">{latencyMs ?? '—'}</span> ms
            </span>
          </div>
          <div className={s.down ? 'pressbox down' : 'pressbox'}>Press</div>
          <div className="said">Sent: reserve a table in Paris for 2</div>
          <div className="sayb">Say what you want</div>
          <div className="tip">Tap anywhere on Press. One buzz: sent. Two buzzes: not connected yet.</div>
        </div>
        <div className="remote">
          <div className="wire">
            <span className="pulse" style={{ '--at': s.pulse ?? 1, opacity: s.pulse === null ? 0 : 1 } as React.CSSProperties} />
          </div>
          <div className="page-row">
            <div className="items">
              {ITEMS.map((name, i) => (
                <div key={name} className={`it${i === s.lit ? ' lit' : ''}${i === s.chosen ? ' sel' : ''}`}>
                  {name}
                </div>
              ))}
            </div>
            <div className="tline">
              <i className={s.left ? 'on' : undefined} style={{ left: '8%' }} data-l="finger down" />
              <i className={s.arrived ? 'r on' : 'r'} style={{ left: '64%' }} data-l="press arrives" />
            </div>
            <p className="res">
              <PhoneLine state={seq.state} />
            </p>
          </div>
        </div>
      </div>
      <ReplayButton {...seq} picture="a late phone press" />
    </div>
  );
}
