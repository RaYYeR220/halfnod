'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Mode } from '@halfnod/engine';
import { nextMove } from '../../lib/play/oracle';
import { HERO_TASK_ID, loadTask, type PackIndex, type PackTask } from '../../lib/play/pack';
import { PlaySession, leavesOf, type PlayView } from '../../lib/play/session';
import type { HostPress } from '../../lib/rtc';
import { Panel } from './panel';
import { PhonePairing } from './phone';
import { TaskPicker } from './picker';
import { ResultCard, type RunResult } from './result';
import { Stage } from './stage';

type Theme = 'a' | 'b';
type Phase = 'intro' | 'playing' | 'done';

/** The page's clock: epoch ms, the same clock phone presses are moved onto. */
const clock = (): number => performance.timeOrigin + performance.now();
/** Holding the switch this long goes back up a level (the extension's long press). */
const HOLD_MS = 1000;
/** A click this soon after a pointerdown or key press is the same press. */
const SAME_PRESS_MS = 1000;
/** Row-column scanning moves fast through long rows: say the highlight at most this often. */
const ROWCOL_SAY_MS = 2500;
const NOTE_MS = 3200;
const MODE_NAME: Record<Mode, string> = { halfnod: 'Halfnod', rowcol: 'Row-column' };

interface Live {
  steps: number;
  presses: number;
  seconds: number;
}

interface HookState {
  phase: Phase;
  mode: Mode;
  flow: string | null;
  stepIndex: number;
  lit: number;
  paused: boolean;
  /** Index the perfect presser would press now, 'resume' while paused, or null. */
  wanted: number | 'resume' | null;
  /** Time left before the highlight moves on, ms. */
  msLeft: number;
  steps: number;
  presses: number;
  /** Steps counted per task step so far. */
  perStep: number[];
  done: boolean;
}

declare global {
  interface Window {
    /** Test hook: what is lit and what a perfect presser would press (read only). */
    __halfnodPlay?: { state(): HookState };
  }
}

function eventTime(ts: number): number {
  const now = performance.now();
  return performance.timeOrigin + (ts > 0 && ts <= now + 1 && now - ts < 1000 ? ts : now);
}

function itemSpeech(v: PlayView): string {
  const it = v.items[v.lit];
  if (!it) return '';
  const n = it.children && it.children.length > 0 ? leavesOf(it).length : 0;
  const kind = it.kind === 'value' ? 'Suggested: ' : '';
  return `${kind}${it.label}${n > 1 ? `, group of ${n}` : ''}`;
}

export function PlayApp({ index, initialTheme, initialTask }: { index: PackIndex; initialTheme: Theme; initialTask: string | null }) {
  const known = (id: string | null): id is string => id !== null && index.tasks.some((t) => t.taskId === id);
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [taskId, setTaskId] = useState<string>(known(initialTask) ? initialTask : HERO_TASK_ID);
  const [task, setTask] = useState<PackTask | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('intro');
  const [mode, setMode] = useState<Mode>('halfnod');
  const [auto, setAuto] = useState(false);
  const [intervalMs, setIntervalMs] = useState(1000);
  const [runs, setRuns] = useState<Partial<Record<Mode, RunResult>>>({});
  const [last, setLast] = useState<RunResult | null>(null);
  const [view, setView] = useState<PlayView | null>(null);
  const [live, setLive] = useState<Live>({ steps: 0, presses: 0, seconds: 0 });
  const [note, setNote] = useState<string | null>(null);
  const [phoneOn, setPhoneOn] = useState(false);
  const [phoneLive, setPhoneLive] = useState(false);
  const [reduced, setReduced] = useState(false);
  const [sayLit, setSayLit] = useState('');
  const [sayEvent, setSayEvent] = useState('');

  const sessionRef = useRef<PlaySession | null>(null);
  const phaseRef = useRef<Phase>('intro');
  const autoRef = useRef(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const panelWrapRef = useRef<HTMLDivElement | null>(null);
  const pressBtnRef = useRef<HTMLButtonElement | null>(null);
  const startBtnRef = useRef<HTMLButtonElement | null>(null);
  const resultRef = useRef<HTMLHeadingElement | null>(null);
  const pickerRef = useRef<HTMLHeadingElement | null>(null);
  const held = useRef<{ t: number; long: boolean; timer: ReturnType<typeof setTimeout> } | null>(null);
  const lastDown = useRef(-Infinity);
  const startRef = useRef<(m: Mode, a: boolean) => void>(() => {});

  useLayoutEffect(() => {
    phaseRef.current = phase;
    autoRef.current = auto;
  }, [phase, auto]);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  // Load the chosen task; a new task starts at the intro.
  useEffect(() => {
    let cancelled = false;
    setTask(null);
    setLoadError(null);
    loadTask(taskId)
      .then((t) => {
        if (cancelled) return;
        setTask(t);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : String(e));
      });
    sessionRef.current = null;
    setPhase('intro');
    setRuns({});
    setLast(null);
    setView(null);
    setNote(null);
    setLive({ steps: 0, presses: 0, seconds: 0 });
    return () => {
      cancelled = true;
    };
  }, [taskId]);

  const setUrl = useCallback((key: string, value: string | null) => {
    const u = new URL(window.location.href);
    if (value === null) u.searchParams.delete(key);
    else u.searchParams.set(key, value);
    window.history.replaceState(null, '', u);
  }, []);

  const flash = useCallback(() => {
    const node = panelWrapRef.current;
    if (!node) return;
    node.classList.add('is-pressed');
    setTimeout(() => node.classList.remove('is-pressed'), 120);
  }, []);

  const start = useCallback(
    (m: Mode, a: boolean) => {
      if (!task) return;
      sessionRef.current = new PlaySession({ task, mode: m, intervalMs, now: clock });
      setMode(m);
      setAuto(a);
      autoRef.current = a;
      setLast(null);
      setNote(null);
      setSayEvent(a ? `Watching ${MODE_NAME[m]} at real speed.` : `${MODE_NAME[m]} scan started. Press Space when the highlight is on what the task needs.`);
      phaseRef.current = 'playing';
      setPhase('playing');
      requestAnimationFrame(() => {
        // The task bar, the page, the panel and the controls together on screen, then the switch is live.
        const narrow = window.matchMedia('(max-width: 600px)').matches;
        (narrow ? stageRef.current : document.getElementById('pl-play'))?.scrollIntoView({ block: 'start', behavior: 'auto' });
        stageRef.current?.focus({ preventScroll: true });
      });
    },
    [task, intervalMs],
  );
  startRef.current = start;

  const press = useCallback(
    (t: number) => {
      const p = phaseRef.current;
      if (p === 'intro') {
        startRef.current('halfnod', false);
        return;
      }
      const s = sessionRef.current;
      if (p !== 'playing' || !s || autoRef.current) return;
      flash();
      s.press(t);
    },
    [flash],
  );

  const back = useCallback(() => {
    const s = sessionRef.current;
    if (phaseRef.current !== 'playing' || !s || autoRef.current) return;
    s.back();
    setSayEvent('Back up one level.');
  }, []);

  // The frame loop: moves the scan, the counters, the announcements, the autoplay.
  useEffect(() => {
    if (phase !== 'playing') return;
    let raf = 0;
    let sig = '';
    let current: PlaySession | null = null;
    let seenEvent = 0;
    let noteUntil = 0;
    let litKey = '';
    let levelKey = '';
    let saidAt = -Infinity;
    let autoKey = '';
    const frame = () => {
      const s = sessionRef.current;
      if (!s) return;
      if (s !== current) {
        // Restarted: a new session counts its events from 1 again.
        current = s;
        sig = '';
        seenEvent = 0;
        noteUntil = 0;
        litKey = '';
        levelKey = '';
        autoKey = '';
      }
      const now = clock();
      if (autoRef.current && s.interactive && !s.pausedByUser) {
        const m = nextMove(s);
        const st = s.scanState();
        if (m.kind === 'resume') s.press(now);
        else if (m.kind === 'press' && !st.paused && st.index === m.index) {
          const k = Math.floor((now - st.startedAt) / s.intervalMs);
          const into = now - st.startedAt - k * s.intervalMs;
          const key = `${st.startedAt}:${k}`;
          if (into >= s.intervalMs * 0.35 && key !== autoKey) {
            autoKey = key;
            flash();
            s.press(now);
          }
        }
      }
      const v = s.view();
      const steps = s.liveSteps();
      const seconds = Math.floor(s.counts.activeMs / 1000);
      for (const e of s.events) {
        if (e.id <= seenEvent) continue;
        seenEvent = e.id;
        if (e.kind === 'typed') continue;
        setSayEvent(e.text);
        setNote(e.text);
        noteUntil = now + NOTE_MS;
      }
      if (noteUntil && now > noteUntil && v.flow !== 'skipped') {
        noteUntil = 0;
        setNote(null);
      }
      const k = [v.flow, v.stepIndex, v.startedAt, v.lit, v.paused, v.buffer, v.page, v.items.length, s.counts.presses, steps, seconds].join('|');
      if (k !== sig) {
        sig = k;
        setView(v);
        setLive({ steps, presses: s.counts.presses, seconds });
      }
      const lk = `${v.stepIndex}:${v.startedAt}:${v.lit}`;
      if (v.lit >= 0 && lk !== litKey) {
        litKey = lk;
        const lvl = `${v.stepIndex}:${v.flow}:${v.path.join('/')}:${v.items.length}`;
        const newLevel = lvl !== levelKey;
        levelKey = lvl;
        if (s.mode === 'halfnod' || newLevel || now - saidAt >= ROWCOL_SAY_MS) {
          saidAt = now;
          setSayLit(itemSpeech(v));
        }
      }
      if (s.done) {
        const r: RunResult = {
          mode: s.mode,
          auto: autoRef.current,
          steps: s.counts.steps,
          presses: s.counts.presses,
          seconds: s.counts.activeMs / 1000,
          perStep: [...s.counts.perStep],
          goalSteps: s.counts.goalSteps,
        };
        setRuns((prev) => ({ ...prev, [s.mode]: r }));
        setLast(r);
        setLive({ steps: r.steps, presses: r.presses, seconds: Math.floor(r.seconds) });
        setNote(null);
        setSayEvent(`Task done in ${r.steps} steps. Measured for this task: Halfnod ${s.task.bench.halfnod}, row-column ${s.task.bench.rowcol}.`);
        phaseRef.current = 'done';
        setPhase('done');
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [phase, flash]);

  useEffect(() => {
    if (phase === 'done') requestAnimationFrame(() => resultRef.current?.focus());
  }, [phase]);

  // Test hook: read-only, so an end-to-end test can press like a perfect presser.
  useEffect(() => {
    window.__halfnodPlay = {
      state(): HookState {
        const s = sessionRef.current;
        const ph = phaseRef.current;
        if (!s) return { phase: ph, mode: 'halfnod', flow: null, stepIndex: 0, lit: -1, paused: false, wanted: null, msLeft: 0, steps: 0, presses: 0, perStep: [], done: false };
        const st = s.scanState();
        const m = nextMove(s);
        const now = clock();
        const k = Math.floor((now - st.startedAt) / s.intervalMs);
        return {
          phase: ph,
          mode: s.mode,
          flow: s.flowKind,
          stepIndex: s.stepModel.index,
          lit: s.interactive && !st.paused ? st.index : -1,
          paused: st.paused,
          wanted: m.kind === 'press' ? m.index : m.kind === 'resume' ? 'resume' : null,
          msLeft: st.startedAt + (k + 1) * s.intervalMs - now,
          steps: s.counts.steps,
          presses: s.counts.presses,
          perStep: [...s.counts.perStep],
          done: s.done,
        };
      },
    };
    return () => {
      delete window.__halfnodPlay;
    };
  }, []);

  // ---------- input ----------

  const onStageKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    // Buttons on the stage (the intro card) keep their own keys.
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      pressBtnRef.current?.focus();
      return;
    }
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.repeat || held.current) return;
    const t = eventTime(e.nativeEvent.timeStamp);
    held.current = {
      t,
      long: false,
      timer: setTimeout(() => {
        if (!held.current) return;
        held.current.long = true;
        back();
      }, HOLD_MS),
    };
  };

  const onStageKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || (e.key !== ' ' && e.key !== 'Enter')) return;
    e.preventDefault();
    const h = held.current;
    held.current = null;
    if (!h) return;
    clearTimeout(h.timer);
    if (!h.long) press(h.t);
  };

  const onStageBlur = () => {
    if (held.current) clearTimeout(held.current.timer);
    held.current = null;
  };

  const onPressDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || e.button > 0) return;
    lastDown.current = performance.now();
    press(eventTime(e.nativeEvent.timeStamp));
  };

  const onPressKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    if (e.repeat) return;
    lastDown.current = performance.now();
    press(eventTime(e.nativeEvent.timeStamp));
  };

  const onPressClick = () => {
    if (performance.now() - lastDown.current < SAME_PRESS_MS) return;
    press(clock());
  };

  const onPhonePress = useCallback((p: HostPress) => press(p.tPress), [press]);

  const togglePause = () => {
    const s = sessionRef.current;
    if (!s || phase !== 'playing') return;
    s.togglePause();
  };

  const stopAuto = () => {
    sessionRef.current = null;
    setAuto(false);
    autoRef.current = false;
    phaseRef.current = 'intro';
    setPhase('intro');
    setView(null);
    setNote(null);
    setLive({ steps: 0, presses: 0, seconds: 0 });
    requestAnimationFrame(() => startBtnRef.current?.focus());
  };

  const changeSpeed = (ms: number) => {
    setIntervalMs(ms);
    sessionRef.current?.setIntervalMs(ms);
  };

  const pickTask = (id: string) => {
    setTaskId(id);
    setUrl('task', id === HERO_TASK_ID ? null : id);
    requestAnimationFrame(() => {
      document.getElementById('pl-play')?.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' });
      startBtnRef.current?.focus({ preventScroll: true });
    });
  };

  const toggleTheme = () => {
    const next: Theme = theme === 'a' ? 'b' : 'a';
    setTheme(next);
    setUrl('theme', next === 'a' ? 'a' : null);
  };

  // ---------- render ----------

  const meta = index.tasks.find((t) => t.taskId === taskId);
  const stepIndex = view?.stepIndex ?? 0;
  const shot = task ? (task.shots.find((s) => s.step === task.steps[stepIndex]?.step) ?? task.shots[0]) : null;
  const goalSteps = mode === 'halfnod' ? (task?.sayGoal.voiceSteps ?? 2) : 0;
  const stageLabel = `${task ? task.task : 'Task'} — page ${stepIndex + 1} of ${task?.nSteps ?? ''}. Press Space or Enter to act as the switch; hold it to go back a level; Escape leaves.`;
  const playing = phase === 'playing';

  return (
    <div className={playing ? 'play is-playing' : 'play'} data-theme={theme}>
      <header className="pl-top">
        <div className="pl-wrap pl-top-in">
          <a className="pl-brand" href="/">
            <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
              <circle cx="11" cy="11" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
              <path d="M11 1.5a9.5 9.5 0 0 1 0 19z" fill="currentColor" />
            </svg>
            Halfnod
          </a>
          <span className="pl-top-label">Playground</span>
          <button type="button" className="pl-btn ghost pl-theme" onClick={toggleTheme} aria-pressed={theme === 'b'}>
            Dark look
          </button>
        </div>
      </header>

      <main className="pl-wrap">
        <section className="pl-intro-h">
          <h1>Be the switch.</h1>
          <p className="pl-lede">
            One real website task, one key. Press <kbd>Space</kbd> when the highlight is on what the task needs. Halfnod heard the goal once
            and starts the scan near your next move; standard row-column scanning crawls the page row by row.
          </p>
        </section>

        <section id="pl-play" className="pl-play" aria-label="Playground">
          <div className="pl-bar">
            <p className="pl-bar-task">
              <span className="pl-muted">Real task · {meta?.website ?? ''}</span> <b>{meta?.task ?? ''}</b>
            </p>
            <dl className="pl-count" aria-live="off">
              <div>
                <dt>Mode</dt>
                <dd className="pl-mode">
                  {MODE_NAME[mode]}
                  {auto && playing ? <span className="pl-auto">auto</span> : null}
                </dd>
              </div>
              <div>
                <dt>Page</dt>
                <dd className="pl-num">
                  {stepIndex + 1}/{task?.nSteps ?? meta?.nSteps ?? ''}
                </dd>
              </div>
              <div>
                <dt>Steps</dt>
                <dd className="pl-num">{live.steps}</dd>
              </div>
              <div>
                <dt>Presses</dt>
                <dd className="pl-num">{live.presses}</dd>
              </div>
              <div>
                <dt>Seconds</dt>
                <dd className="pl-num">{live.seconds}</dd>
              </div>
            </dl>
          </div>
          <p className="pl-measure">
            Measured for this task: Halfnod <b className="pl-num">{meta?.bench.halfnod ?? '–'}</b> steps, row-column{' '}
            <b className="pl-num">{meta?.bench.rowcol ?? '–'}</b> (benchmark, perfect presser).
            {mode === 'halfnod' ? ` Halfnod counts start at ${goalSteps}: saying the goal once is two presses.` : ''}
          </p>

          <div className="pl-grid">
            {task && shot ? (
              <Stage
                ref={stageRef}
                taskId={task.taskId}
                shot={shot}
                marks={view?.marks ?? []}
                focus={view?.focus ?? null}
                pageKey={`${task.taskId}:${stepIndex}`}
                reduced={reduced}
                label={stageLabel}
                onKeyDown={onStageKeyDown}
                onKeyUp={onStageKeyUp}
                onBlur={onStageBlur}
              >
                {view?.flow === 'skipped' && view.note ? <div className="pl-card pl-skip">{view.note}</div> : null}
                {view?.flow === 'landed' ? (
                  <div className="pl-toast" aria-hidden="true">
                    Landed
                  </div>
                ) : null}
              </Stage>
            ) : (
              <div className="pl-stage pl-loading" role="status">
                {loadError ? `Could not load the task: ${loadError}` : 'Loading the task…'}
              </div>
            )}
            <div ref={panelWrapRef} className="pl-panel-wrap">
              {phase === 'intro' ? (
                <div className="pl-intro">
                  <p className="pl-eyebrow">Real page · {task?.website ?? meta?.website}</p>
                  <p className="pl-intro-task">{task?.task ?? meta?.task}</p>
                  <p>
                    You are the switch user. Halfnod heard the goal once{task ? <>: <b>“{task.sayGoal.text}”</b></> : null}.
                  </p>
                  <p>
                    Press when the highlight is on what the task needs. A group opens; the right element takes you to the next page; a wrong one
                    says “Not this one” and the scan goes on.
                  </p>
                  <div className="pl-actions">
                    <button ref={startBtnRef} type="button" className="pl-btn primary" onClick={() => start('halfnod', false)} disabled={!task}>
                      Start
                    </button>
                    <button type="button" className="pl-btn ghost" onClick={() => start('halfnod', true)} disabled={!task}>
                      Watch it
                    </button>
                  </div>
                  <button type="button" className="pl-btn link" onClick={() => start('rowcol', false)} disabled={!task}>
                    Start with standard row-column scanning instead
                  </button>
                </div>
              ) : phase === 'done' && last ? (
                <div className="pl-intro">
                  <p className="pl-eyebrow">
                    {MODE_NAME[last.mode]} · {last.auto ? 'watched run' : 'your run'}
                  </p>
                  <p className="pl-intro-task">
                    Done in <span className="pl-num">{last.steps}</span> steps.
                  </p>
                  <p>
                    Measured for this task: Halfnod <b className="pl-num">{task?.bench.halfnod}</b>, row-column{' '}
                    <b className="pl-num">{task?.bench.rowcol}</b>. The comparison is below.
                  </p>
                  <div className="pl-actions">
                    <button type="button" className="pl-btn primary" onClick={() => resultRef.current?.focus()}>
                      See the result
                    </button>
                  </div>
                </div>
              ) : (
              <Panel
                mode={mode}
                goal={task?.sayGoal.text ?? ''}
                view={playing ? view : null}
                note={playing ? (note ?? (view?.paused ? 'Paused. Press to go on.' : null)) : null}
                reduced={reduced}
                auto={auto && playing}
                counts={playing ? { steps: live.steps, presses: live.presses } : undefined}
              />
              )}
            </div>
          </div>

          <div className="pl-controls" role="group" aria-label="Controls">
            {auto && playing ? (
              <button type="button" className="pl-btn primary pl-press" onClick={stopAuto}>
                Stop watching
              </button>
            ) : (
              <button
                ref={pressBtnRef}
                type="button"
                className="pl-btn primary pl-press"
                onPointerDown={onPressDown}
                onKeyDown={onPressKey}
                onClick={onPressClick}
                disabled={!task}
                aria-describedby="pl-press-hint"
              >
                <span className="pl-dot" aria-hidden="true" />
                Press
              </button>
            )}
            <button type="button" className="pl-btn ghost" onClick={back} disabled={!playing || auto}>
              Back a level
            </button>
            <button type="button" className="pl-btn ghost" onClick={togglePause} disabled={!playing}>
              {view?.paused ? 'Resume' : 'Pause'}
            </button>
            <button type="button" className="pl-btn ghost" onClick={() => start(mode, false)} disabled={!task || phase === 'intro'}>
              Restart task
            </button>
            {!playing ? (
              <button type="button" className="pl-btn ghost" onClick={() => start(phase === 'done' ? mode : 'halfnod', true)} disabled={!task}>
                Watch it
              </button>
            ) : null}
            <button type="button" className="pl-btn ghost" aria-expanded={phoneOn} onClick={() => setPhoneOn((v) => !v)}>
              {phoneOn ? (phoneLive ? 'Phone connected' : 'Hide phone pairing') : 'Use your phone'}
            </button>
            <label className="pl-speed">
              <span>
                Speed <span className="pl-num">{(intervalMs / 1000).toFixed(1)} s</span> per step
              </span>
              <input type="range" min={500} max={1500} step={100} value={intervalMs} onChange={(e) => changeSpeed(Number(e.target.value))} />
            </label>
          </div>
          <p id="pl-press-hint" className="pl-hint">
            Click the page and press <kbd>Space</kbd> or <kbd>Enter</kbd>, tap Press, or pair your phone. Hold the key a second to go back a
            level.
          </p>
          {phoneOn ? (
            <PhonePairing
              onPress={onPhonePress}
              onStatus={(s) => setPhoneLive(s.state === 'connected')}
              onClose={() => {
                setPhoneOn(false);
                setPhoneLive(false);
              }}
            />
          ) : null}
        </section>

        <p className="sr-only" aria-live="polite" aria-atomic="true">
          {sayLit}
        </p>
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {sayEvent}
        </p>

        {phase === 'done' && last && task ? (
          <ResultCard
            ref={resultRef}
            task={task}
            last={last}
            runs={runs}
            onTry={(m) => start(m, false)}
            onWatch={(m) => start(m, true)}
            onAgain={() => start(last.mode, false)}
            onPick={() => requestAnimationFrame(() => pickerRef.current?.focus())}
          />
        ) : null}

        <TaskPicker ref={pickerRef} index={index} current={taskId} onPick={pickTask} />
      </main>

      <footer className="pl-foot">
        <div className="pl-wrap">
          <p>
            Tasks, pages and element boxes: Multimodal-Mind2Web, OSU NLP Group, OpenRAIL license (Deng et al., “Mind2Web: Towards a
            Generalist Agent for the Web”, NeurIPS 2023). Screenshots are shown as captured; areas that show a person are blurred.
          </p>
          <p>
            Measured numbers: Halfnod benchmark, iteration {index.tasks.length > 0 ? 'v2' : ''}, test_website split (bench/results/v2). The
            scan you play is computed in your browser by the same engine.
          </p>
        </div>
      </footer>
    </div>
  );
}
