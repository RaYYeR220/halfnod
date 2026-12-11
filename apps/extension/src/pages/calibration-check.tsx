import { useEffect, useRef, useState } from 'preact/hooks';
import { browser } from 'wxt/browser';
import {
  CALIBRATION,
  createCalibration,
  describeResult,
  summarize,
  type Calibration,
  type CalibrationFrame,
  type CalibrationResult,
} from '../shared/calibration';
import { toLocalTime, type BgRequest } from '../shared/messages';
import type { Settings } from '../shared/settings';
import { saveSettings } from '../shared/store';

/** A short pause before the first box lights, so the person can get ready. */
const LEAD_IN_MS = 800;
const KEY_NAMES: Record<string, string> = { Space: 'Space', Enter: 'Enter' };

type Phase = { kind: 'idle' } | { kind: 'running' } | { kind: 'result'; result: CalibrationResult; text: string; previousMs: number; saved: boolean };

/**
 * The 60-second timing check. Works with the select keys (Space, Enter or whatever is set) and with
 * the phone switch, whose presses come straight from the offscreen document.
 */
export function CalibrationCheck(props: { settings: Settings; onSaved: (s: Settings) => void }) {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [frame, setFrame] = useState<CalibrationFrame | null>(null);
  const cal = useRef<Calibration | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const settingsRef = useRef(props.settings);
  settingsRef.current = props.settings;

  useEffect(() => {
    if (phase.kind !== 'running') return;
    const c = cal.current;
    if (!c) return;
    area.current?.focus();
    let raf = 0;
    let shown = '';

    const finish = async (): Promise<void> => {
      const result = summarize(c.trials());
      const previousMs = settingsRef.current.intervalMs;
      let saved = false;
      if (result.recommendedMs !== null && result.p90Ms !== null) {
        const next = await saveSettings({
          intervalMs: result.recommendedMs,
          calibration: { at: Date.now(), trials: result.trials, hits: result.hits, p90Ms: Math.round(result.p90Ms), recommendedMs: result.recommendedMs },
        });
        props.onSaved(next);
        saved = true;
      }
      setPhase({ kind: 'result', result, text: describeResult(result, previousMs), previousMs, saved });
    };

    const loop = (): void => {
      const f = c.tick(performance.now());
      const key = `${f.lit}/${f.target}/${f.trial}/${f.done}`;
      if (key !== shown) {
        shown = key;
        setFrame(f);
      }
      if (f.done) {
        void finish();
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    const isPressKey = (e: KeyboardEvent): boolean => !e.ctrlKey && !e.metaKey && !e.altKey && settingsRef.current.pressKeys.includes(e.code);
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.code === 'Escape') {
        e.preventDefault();
        setPhase({ kind: 'idle' });
        return;
      }
      if (!isPressKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) c.press(e.timeStamp);
    };
    const swallow = (e: KeyboardEvent): void => {
      if (isPressKey(e)) e.preventDefault();
    };
    // Phone presses arrive from the offscreen document; the copy the background forwards to the tab is ignored.
    const onMessage = (msg: BgRequest, sender: { url?: string }): void => {
      if (msg?.type !== 'press' || msg.src !== 'phone' || !sender.url?.includes('/offscreen.html')) return;
      if (document.visibilityState === 'visible') c.press(toLocalTime(msg.tPress));
    };
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', swallow, true);
    window.addEventListener('keypress', swallow, true);
    browser.runtime.onMessage.addListener(onMessage);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', swallow, true);
      window.removeEventListener('keypress', swallow, true);
      browser.runtime.onMessage.removeListener(onMessage);
    };
  }, [phase.kind]);

  const start = (): void => {
    cal.current = createCalibration({ start: performance.now() + LEAD_IN_MS });
    setFrame(null);
    setPhase({ kind: 'running' });
  };

  const putBack = async (previousMs: number): Promise<void> => {
    props.onSaved(await saveSettings({ intervalMs: previousMs }));
    if (phase.kind === 'result') setPhase({ ...phase, saved: false, text: `Each item stays lit for ${(previousMs / 1000).toFixed(2)} s, as before.` });
  };

  const keyName = KEY_NAMES[props.settings.pressKeys[0]] ?? props.settings.pressKeys[0] ?? 'Space';

  if (phase.kind === 'running') {
    const f = frame;
    const trial = Math.min(f?.trial ?? 1, CALIBRATION.trials);
    return (
      <div class="cal-area" ref={area} tabIndex={-1} aria-describedby="cal-status">
        <div class="cal-boxes" aria-hidden="true">
          {Array.from({ length: CALIBRATION.boxes }, (_, i) => (
            <div key={i} class={`cal-box${f && i === f.lit ? ' is-lit' : ''}${f && i === f.target ? ' is-target' : ''}`}>
              {f && i === f.target ? 'Target' : ''}
            </div>
          ))}
        </div>
        <p id="cal-status" class="status" role="status" aria-live="polite">
          Try {trial} of {CALIBRATION.trials}: press {keyName} or your phone when the Target box lights up.
        </p>
        <button type="button" onClick={() => setPhase({ kind: 'idle' })}>
          Stop (Esc)
        </button>
      </div>
    );
  }

  return (
    <div class="cal">
      <p>
        Eight boxes light up one after another, {(CALIBRATION.stepMs / 1000).toFixed(1)} s each. Press {keyName} (or the phone switch) when the box
        marked Target lights up. Twelve tries take about a minute; then Halfnod sets how long each item stays lit.
      </p>
      {phase.kind === 'result' ? (
        <p class="status" role="status">
          {phase.text}
        </p>
      ) : props.settings.calibration ? (
        <p class="muted">
          Last check: {new Date(props.settings.calibration.at).toLocaleDateString()}, suggested {(props.settings.calibration.recommendedMs / 1000).toFixed(2)} s.
        </p>
      ) : null}
      <div class="row">
        <button type="button" class="primary" onClick={start}>
          {phase.kind === 'result' ? 'Run the check again' : 'Start the timing check'}
        </button>
        {phase.kind === 'result' && phase.saved && phase.previousMs !== phase.result.recommendedMs ? (
          <button type="button" onClick={() => void putBack(phase.previousMs)}>
            Put back {(phase.previousMs / 1000).toFixed(2)} s
          </button>
        ) : null}
      </div>
    </div>
  );
}
