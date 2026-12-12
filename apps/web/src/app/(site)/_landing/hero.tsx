'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { INTRO_MS, Replay, TICK, finalReadout, type Phase, type PressResult, type Readout } from '../../../lib/hero/replay';
import { FieldScene } from '../../../lib/hero/scene';
import { HERO, type Regime } from '../../../lib/hero/task';

interface HookState {
  phase: Phase;
  action: number;
  lit: number;
  /** Index a press should hit now; -1 when nothing is being scanned. */
  wanted: number;
  steps: number;
  you: boolean;
  typed: boolean;
}

declare global {
  interface Window {
    /** Test hook: what is lit and what to press (read only). */
    __halfnodHero?: { state(): HookState };
  }
}

const REGIMES: { id: Regime; title: string; note: string }[] = [
  { id: 'say', title: 'Short goal, spoken', note: `“${HERO.sayGoal}”` },
  { id: 'full', title: 'Full sentence', note: 'upper bound, known in advance' },
];

const typing = HERO.steps.find((s) => s.op === 'TYPE')!;
const minutes = (steps: number): string => `about ${Math.round(steps / 60)} minutes`;
const perAction = (f: (s: (typeof HERO.steps)[number]) => number): string => HERO.steps.map(f).join(', ');

/** The numbers behind the replay, for people who do not see it. */
const ALT =
  `Real task from Mind2Web on ${HERO.website}: ${HERO.task} ${HERO.steps.length} actions. Steps per action, row-column scanning: ` +
  `${perAction((s) => s.rowcol)}, total ${HERO.totals.rowcol}, ${minutes(HERO.totals.rowcol)} at one step a second. ` +
  `Halfnod with the short goal spoken (${HERO.dictation} steps to dictate it): ${perAction((s) => s.reg.say.steps)}, total ${HERO.totals.say}. ` +
  `With the full sentence known in advance: total ${HERO.totals.full}. Typing "${typing.value}" takes one press on a value card instead of ` +
  `${typing.rcEntry} steps on a row-column keyboard.`;

function pressSpeech(r: PressResult, replay: Replay): string {
  const { step, count } = replay;
  switch (r) {
    case 'restarted':
      return 'Replay restarted.';
    case 'wait':
      return 'Wait for the next action.';
    case 'miss':
      return 'Not on the target. The scan goes on.';
    case 'group':
      return 'Group chosen.';
    case 'field':
      return `${step.field} field reached. Value cards are offered.`;
    case 'typed':
      return `Typed "${step.value}" in one press: ${count} steps. Row-column needs ${step.rowcol}.`;
    case 'done':
      return `${step.action}: ${count} steps. Row-column needs ${step.rowcol}.`;
  }
}

function nowText(now: Readout['now']): string {
  switch (now.kind) {
    case 'goal':
      return now.regime === 'say' ? `The goal is said once: ${HERO.dictation} steps.` : 'Full sentence known in advance: the upper bound.';
    case 'wrong':
      return 'Not there. The scan goes on.';
    case 'action':
      return `Action ${now.n} of ${HERO.steps.length}: ${now.action}.`;
    case 'end':
      return `Whole task: ${now.halfnod} steps against ${now.rowcol} for row-column.`;
  }
}

function NowLine({ now }: { now: Readout['now'] }) {
  switch (now.kind) {
    case 'goal':
      return now.regime === 'say' ? (
        <>
          The goal is said once: <b>{HERO.dictation} steps</b>, start and stop dictation.
        </>
      ) : (
        <>Full sentence known in advance: the upper bound.</>
      );
    case 'wrong':
      return <>Not there. The scan goes on.</>;
    case 'action':
      return (
        <>
          Action {now.n} of {HERO.steps.length} · <b>{now.action}</b>
          {now.card ? ' · value card' : ''}
        </>
      );
    case 'end':
      return (
        <>
          {now.you ? 'With you as the switch' : `Whole task, ${HERO.steps.length} actions`}: <b>{now.halfnod} steps</b> against <b>{now.rowcol}</b> for
          row-column ({minutes(now.rowcol)}, at a step a second).
        </>
      );
  }
}

/** The counters beside the field. Read out by the field's description instead, so they stay quiet. */
function Counters({ r }: { r: Readout }) {
  return (
    <div aria-hidden="true">
      <div className="counts">
        <div>
          <span className="k">
            <span className="sw hn" />
            Halfnod <span className="you">You</span>
          </span>
          <span className="v">{r.halfnod}</span>
          <span className="of">{r.halfnodNote}</span>
        </div>
        <div>
          <span className="k">
            <span className="sw rc" />
            Row-column
          </span>
          <span className="v rc">{r.rowcol}</span>
          <span className="of">{r.rowcolNote}</span>
        </div>
      </div>
      <div className="rail">
        {r.rail.map((s, i) => (
          <i key={i} data-s={s} />
        ))}
      </div>
      <p className="now">
        <NowLine now={r.now} />
      </p>
    </div>
  );
}

const FIRST = new Replay(HERO, () => 0).readout();
const LAST = finalReadout(HERO);

/**
 * The hero: one real task replayed at real speed on the page it was recorded on. The canvas is a switch
 * while it has focus (Space or Enter) or is clicked. The server sends `still` and the claim, so the fold is
 * complete before any of this runs.
 */
export function Hero({ still, claim }: { still: ReactNode; claim: ReactNode }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const radioRefs = useRef<Partial<Record<Regime, HTMLButtonElement | null>>>({});
  const controls = useRef<{ press(): void; step(): void; setPaused(p: boolean): void; setRegime(r: Regime): void } | null>(null);
  const [readout, setReadout] = useState<Readout>(FIRST);
  const [regime, setRegimeState] = useState<Regime>('say');
  const [paused, setPausedState] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [live, setLive] = useState(false);
  const [say, setSay] = useState('');

  useEffect(() => {
    const canvas = canvasRef.current;
    const card = cardRef.current;
    if (!canvas || !card) return;
    const now = (): number => performance.now();
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const styles = getComputedStyle(canvas);
    const replay = new Replay(HERO, now);
    if (reduce) replay.decisive();

    let raf = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let isPaused = reduce;
    let onScreen = true;
    let cardShown = false;
    let seen = '';
    let pageIndex = replay.index;
    const running = (): boolean => !isPaused && onScreen && !document.hidden && !reduce;

    const show = (): void => {
      const r = replay.readout();
      const key = JSON.stringify(r);
      if (key === seen) return;
      seen = key;
      cardShown = r.cards !== null;
      setReadout(r);
    };
    const placeCard = (): void => {
      if (!cardShown) return;
      const { left, top } = scene.cardPosition(card.offsetWidth || 420);
      card.style.left = `${left}px`;
      card.style.top = `${top}px`;
    };
    const frame = (t: number): void => {
      scene.draw(t, { paused: isPaused, cardShown });
      placeCard();
      if (replay.phase === 'tally') show();
      raf = running() ? requestAnimationFrame(frame) : 0;
    };
    const redraw = (): void => {
      if (!raf) frame(now());
    };
    const kick = (): void => {
      if (!raf && running()) raf = requestAnimationFrame(frame);
    };
    const scene = new FieldScene(canvas, replay, {
      reduce,
      sans: styles.getPropertyValue('--body').trim() || 'sans-serif',
      mono: styles.getPropertyValue('--mono').trim() || 'monospace',
      onImage: redraw,
    });

    /** After anything moved the replay: the camera follows, the counters and the card catch up. */
    const sync = (): void => {
      if (replay.phase === 'intro') scene.jump();
      else if (replay.index !== pageIndex) scene.glide(now());
      pageIndex = replay.index;
      show();
    };
    const beat = (): void => {
      timer = undefined;
      const wait = replay.tick();
      sync();
      if (running()) timer = setTimeout(beat, wait);
    };
    const play = (ms: number): void => {
      if (timer === undefined && running()) timer = setTimeout(beat, ms);
    };
    const halt = (): void => {
      clearTimeout(timer);
      timer = undefined;
    };
    const resume = (ms: number): void => {
      halt();
      play(ms);
      kick();
    };
    const setPaused = (p: boolean): void => {
      isPaused = p;
      setPausedState(p);
      if (p) {
        halt();
        redraw();
      } else resume(TICK);
    };

    controls.current = {
      setPaused,
      press() {
        const result = replay.press();
        sync();
        setSay(pressSpeech(result, replay));
        if (result !== 'wait') {
          card.dataset.pressed = '';
          setTimeout(() => delete card.dataset.pressed, 120);
        }
        if (result === 'restarted') resume(INTRO_MS);
        redraw();
      },
      step() {
        if (!isPaused) setPaused(true);
        replay.stepOnce();
        sync();
        redraw();
        setSay(nowText(replay.readout().now));
      },
      setRegime(r) {
        replay.setRegime(r);
        sync();
        redraw();
        resume(INTRO_MS);
        setSay(r === 'say' ? `Goal spoken: ${HERO.sayGoal}. Replay restarted.` : 'Full sentence known in advance, the upper bound. Replay restarted.');
      },
    };
    window.__halfnodHero = {
      state: () => ({
        phase: replay.phase,
        action: replay.index,
        lit: replay.lit,
        wanted: replay.wanted,
        steps: replay.readout().halfnod,
        you: replay.mode === 'you',
        typed: replay.typed,
      }),
    };

    // Off screen or in a background tab the drawing and the clock stop, and go on from there.
    const onVisibility = (): void => {
      if (running()) {
        play(TICK);
        kick();
      } else halt();
    };
    const seenOnScreen = new IntersectionObserver(
      (entries) => {
        onScreen = entries[0].isIntersecting;
        onVisibility();
      },
      { threshold: 0.05 },
    );
    seenOnScreen.observe(canvas);
    document.addEventListener('visibilitychange', onVisibility);
    const sized = new ResizeObserver(() => {
      scene.resize();
      redraw();
    });
    sized.observe(canvas);
    void document.fonts?.ready.then(redraw);
    const idle = setTimeout(() => scene.loadAll(), 1200);

    setReduced(reduce);
    setPausedState(reduce);
    show();
    redraw();
    setLive(true);
    resume(INTRO_MS);

    return () => {
      halt();
      clearTimeout(idle);
      cancelAnimationFrame(raf);
      seenOnScreen.disconnect();
      sized.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      controls.current = null;
      delete window.__halfnodHero;
    };
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLCanvasElement>): void => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (!e.repeat) controls.current?.press();
  };

  const choose = useCallback((r: Regime) => {
    setRegimeState(r);
    controls.current?.setRegime(r);
  }, []);

  const pauseLabel = paused ? 'Play' : 'Pause';
  const cards = readout.cards;

  return (
    <>
      {still}
      <canvas
        ref={canvasRef}
        className="field js-only"
        data-live={live ? '' : undefined}
        tabIndex={0}
        role="button"
        aria-label="Replay of a real task: a tripadvisor page drawn as the boxes a switch scanner can reach, each box brighter where the model expects the next click. Halfnod's highlight lands on the right element in a few steps while a row-column highlight crawls the rows. Press Space or Enter to act as the switch."
        aria-describedby="field-desc"
        onKeyDown={onKeyDown}
        onClick={() => controls.current?.press()}
      />
      <div className="scrim" />
      <div ref={cardRef} className={cards ? 'vcard on' : 'vcard'} aria-hidden="true">
        {cards?.items.map((c) => (
          <div key={c.label} className={c.lit ? 'vi lit' : 'vi'}>
            <span className="kind">{c.kind === 'keyboard' ? ' ' : cards.typed ? 'Typed in one press' : 'Value card · one press'}</span>
            <span>{c.label}</span>
            <span className="tag-now">Now</span>
          </div>
        ))}
      </div>
      {reduced ? null : (
        <button className="ctrl pause-m js-only" type="button" onClick={() => controls.current?.setPaused(!paused)}>
          {pauseLabel}
          <span className="sr-only"> the replay</span>
        </button>
      )}

      <div className="dock">
        <div className="wrap">
          {claim}
          <aside className={readout.you ? 'hud rise d2 is-you' : 'hud rise d2'} aria-label="Replay of a real task: readout and controls">
            <div className="nojs">
              <Counters r={LAST} />
            </div>
            <div className="js-only">
              <Counters r={readout} />
              <div className="goals" role="radiogroup" aria-label="How the goal was given">
                {REGIMES.map((g, i) => (
                  <button
                    key={g.id}
                    ref={(el) => {
                      radioRefs.current[g.id] = el;
                    }}
                    className="goal"
                    type="button"
                    role="radio"
                    aria-checked={regime === g.id}
                    tabIndex={regime === g.id ? 0 : -1}
                    onClick={() => regime !== g.id && choose(g.id)}
                    onKeyDown={(e) => {
                      if (!['ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].includes(e.key)) return;
                      e.preventDefault();
                      const next = REGIMES[(i + 1) % REGIMES.length].id;
                      choose(next);
                      radioRefs.current[next]?.focus();
                    }}
                  >
                    {g.title}
                    <small>{g.note}</small>
                  </button>
                ))}
              </div>
              <div className="ctrls">
                {reduced ? null : (
                  <button className="ctrl" type="button" onClick={() => controls.current?.setPaused(!paused)}>
                    <svg width="13" height="13" viewBox="0 0 14 14" aria-hidden="true">
                      {paused ? <path d="M3 1.5l9 5.5-9 5.5z" fill="currentColor" /> : <path d="M2 1.5h3.2v11H2zM8.8 1.5H12v11H8.8z" fill="currentColor" />}
                    </svg>
                    {pauseLabel}
                  </button>
                )}
                <button className="ctrl" type="button" onClick={() => controls.current?.step()}>
                  Step
                </button>
                <span className="hint">
                  {reduced ? '' : 'Real speed, '}1 step = 1 s. Focus the page and press <kbd>Space</kbd> to be the switch.
                </span>
              </div>
            </div>
          </aside>
        </div>
      </div>
      <p id="field-desc" className="sr-only">
        {ALT}
      </p>
      <p className="sr-only" aria-live="polite">
        {say}
      </p>
    </>
  );
}
