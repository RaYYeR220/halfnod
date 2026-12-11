/**
 * The timing check: eight boxes scanned at 1.2 s, one of them the target. The person presses when the
 * target lights; twelve tries take about a minute. From the reaction times comes a suggested scan
 * interval: clamp(round50(p90 reaction + 250), 400, 2500).
 */

export const CALIBRATION = { boxes: 8, stepMs: 1200, trials: 12 } as const;

/** The target lights this many steps after a try begins (2 or 3), so it cannot be pressed blind. */
const LEAD_MIN = 2;
const LEAD_MAX = 3;
/** A try with no press ends one step after the target's window; a press arriving late (phone lag) still counts this long after. */
const GRACE_MS = 600;
/** Fewer usable tries than this and no interval is suggested. */
const MIN_USABLE = 6;
const MARGIN_MS = 250;
export const RECOMMEND_RANGE = { min: 400, max: 2500 } as const;

export type TrialOutcome = 'hit' | 'late' | 'early' | 'none';

export interface Trial {
  target: number;
  /** When the target lit (same clock as the presses). */
  litAt: number;
  pressAt: number | null;
  outcome: TrialOutcome;
}

export interface CalibrationFrame {
  /** Box lit now. */
  lit: number;
  /** Box to press on in the current try. */
  target: number;
  /** 1-based number of the current try; trials + 1 once done. */
  trial: number;
  done: boolean;
}

export interface Calibration {
  tick(now: number): CalibrationFrame;
  /** A press at time t (it may arrive a little after t, as phone presses do). */
  press(t: number): void;
  trials(): Trial[];
}

export function round50(ms: number): number {
  return Math.round(ms / 50) * 50;
}

/** The scan interval for a 90th-percentile reaction time. */
export function recommendInterval(p90Ms: number): number {
  return Math.min(RECOMMEND_RANGE.max, Math.max(RECOMMEND_RANGE.min, round50(p90Ms + MARGIN_MS)));
}

/** Nearest-rank percentile, q in (0, 1]. */
export function percentile(xs: readonly number[], q: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

export function createCalibration(opts: { start: number; random?: () => number; boxes?: number; stepMs?: number; trials?: number }): Calibration {
  const boxes = opts.boxes ?? CALIBRATION.boxes;
  const stepMs = opts.stepMs ?? CALIBRATION.stepMs;
  const total = opts.trials ?? CALIBRATION.trials;
  const random = opts.random ?? Math.random;
  const start = opts.start;
  const done: Trial[] = [];

  const stepAt = (t: number): number => Math.floor((t - start) / stepMs);
  const timeOf = (step: number): number => start + step * stepMs;

  interface Current {
    beginStep: number;
    targetStep: number;
    target: number;
  }
  let cur: Current | null = null;

  const begin = (beginStep: number): void => {
    const lead = LEAD_MIN + Math.floor(random() * (LEAD_MAX - LEAD_MIN + 1));
    const targetStep = beginStep + lead;
    cur = { beginStep, targetStep, target: ((targetStep % boxes) + boxes) % boxes };
  };

  const finish = (pressAt: number | null, outcome: TrialOutcome, nextStep: number): void => {
    if (!cur) return;
    done.push({ target: cur.target, litAt: timeOf(cur.targetStep), pressAt, outcome });
    cur = null;
    if (done.length < total) begin(nextStep);
  };

  /** Ends tries nobody pressed in, up to time t. */
  const expire = (t: number): void => {
    while (cur) {
      const deadline = timeOf(cur.targetStep + 2);
      if (t < deadline + GRACE_MS) return;
      finish(null, 'none', stepAt(t) + 1);
    }
  };

  begin(0);

  return {
    tick(now) {
      expire(now);
      const step = Math.max(0, stepAt(now));
      return {
        lit: step % boxes,
        target: cur?.target ?? -1,
        trial: done.length + 1,
        done: done.length >= total,
      };
    },
    press(t) {
      if (!cur || !Number.isFinite(t)) return;
      const c: Current = cur;
      // Presses from before this try began answered the previous one (or nothing).
      if (t < timeOf(c.beginStep)) return;
      const litAt = timeOf(c.targetStep);
      const outcome: TrialOutcome = t < litAt ? 'early' : t < litAt + stepMs ? 'hit' : t < litAt + 2 * stepMs ? 'late' : 'none';
      if (outcome === 'none') return;
      finish(t, outcome, stepAt(Math.max(t, litAt)) + 1);
    },
    trials: () => [...done],
  };
}

export interface CalibrationResult {
  trials: number;
  hits: number;
  late: number;
  early: number;
  none: number;
  /** Tries not caught inside the target's window. */
  missRate: number;
  /** Press − target lit, for presses at or after it. */
  reactions: number[];
  p50Ms: number | null;
  /** 90th percentile, counting tries with no press as the longest wait. */
  p90Ms: number | null;
  recommendedMs: number | null;
}

export function summarize(trials: readonly Trial[], stepMs: number = CALIBRATION.stepMs): CalibrationResult {
  const count = (o: TrialOutcome): number => trials.filter((t) => t.outcome === o).length;
  const reactions = trials.filter((t) => (t.outcome === 'hit' || t.outcome === 'late') && t.pressAt !== null).map((t) => (t.pressAt as number) - t.litAt);
  const none = count('none');
  const usable = [...reactions, ...Array<number>(none).fill(2 * stepMs)];
  const p90 = percentile(usable, 0.9);
  const hits = count('hit');
  return {
    trials: trials.length,
    hits,
    late: count('late'),
    early: count('early'),
    none,
    missRate: trials.length ? (trials.length - hits) / trials.length : 0,
    reactions,
    p50Ms: percentile(reactions, 0.5),
    p90Ms: p90,
    recommendedMs: p90 !== null && usable.length >= MIN_USABLE ? recommendInterval(p90) : null,
  };
}

const sec = (ms: number): string => `${(ms / 1000).toFixed(2)} s`;

/** The result in plain words. */
export function describeResult(r: CalibrationResult, previousMs: number): string {
  const misses: string[] = [];
  if (r.late) misses.push(`${r.late} a little late`);
  if (r.early) misses.push(`${r.early} too early`);
  if (r.none) misses.push(`${r.none} with no press`);
  const caught = `You pressed in time on ${r.hits} of ${r.trials} tries${misses.length ? ` (${misses.join(', ')})` : ''}.`;
  if (r.recommendedMs === null || r.p90Ms === null) {
    return `${caught} That is not enough to suggest a timing, so each item still stays lit for ${sec(previousMs)}. Try again when you are ready.`;
  }
  const speed = r.none ? '' : ` Nine times out of ten you pressed within ${sec(r.p90Ms)} of the target lighting up.`;
  const change = r.recommendedMs === previousMs ? `Each item stays lit for ${sec(r.recommendedMs)}, as before.` : `Each item now stays lit for ${sec(r.recommendedMs)} (it was ${sec(previousMs)}).`;
  return `${caught}${speed} ${change}`;
}
