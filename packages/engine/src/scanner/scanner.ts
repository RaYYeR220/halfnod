import type { BackResult, ScanItem, ScanState, Scanner, ScannerOptions } from './types';

/** How far back historyAt can see. */
export const SCAN_HISTORY_MS = 10_000;

const DEFAULT_LOOPS = 3;
const MAX_RUNS = 64;

/**
 * One uninterrupted scan of a level. Item (offset + k) mod n is lit on
 * [start + k·interval, start + (k+1)·interval) until the run stops (pause) or ends (next run).
 */
interface Run {
  items: ScanItem[];
  path: string[];
  offset: number;
  start: number;
  stop: number;
  end: number;
}

/** A level on the way down: its items and where its group sits in the parent level. */
interface Frame {
  id: string;
  items: ScanItem[];
  at: number;
}

export function createScanner(opts: ScannerOptions): Scanner {
  const interval = opts.intervalMs;
  if (!(interval > 0 && Number.isFinite(interval))) {
    throw new RangeError(`intervalMs must be a positive number, got ${interval}`);
  }
  const loops = opts.loopsBeforePause ?? DEFAULT_LOOPS;
  const autoPause = loops > 0 && Number.isFinite(loops);

  const first = opts.now();
  let latest = Number.isFinite(first) ? first : 0;
  let paused = false;
  let frames: Frame[] = [{ id: '', items: [], at: 0 }];
  let run: Run = { items: [], path: [], offset: 0, start: latest, stop: Infinity, end: Infinity };
  const runs: Run[] = [run];

  /** Moves the scanner's time forward (never back) and applies the auto-pause. */
  const sync = (t: number): number => {
    if (t > latest) latest = t;
    if (!paused && latest >= run.stop) paused = true;
    return latest;
  };

  /** Starts scanning the innermost frame at the current time, highlighting `offset` first. */
  const begin = (offset: number): void => {
    const t = latest;
    const items = frames[frames.length - 1].items;
    const fullLoops = autoPause && items.length > 0 ? t + loops * items.length * interval : Infinity;
    run.end = t;
    run = {
      items,
      path: frames.slice(1).map((f) => f.id),
      offset,
      start: t,
      stop: paused ? t : fullLoops,
      end: Infinity,
    };
    runs.push(run);
    while (runs.length > MAX_RUNS || (runs.length > 1 && runs[0].end < t - SCAN_HISTORY_MS)) runs.shift();
  };

  const litAt = (r: Run, t: number): number | null => {
    const n = r.items.length;
    if (n === 0 || t < r.start || t >= r.stop || t >= r.end) return null;
    return (r.offset + Math.floor((t - r.start) / interval)) % n;
  };

  const snapshot = (): ScanState => {
    const index = run.items.length === 0 ? -1 : paused ? 0 : (litAt(run, latest) ?? 0);
    return { path: [...run.path], level: run.items, index, paused, startedAt: run.start };
  };

  const resume = (): void => {
    paused = false;
    begin(0);
  };

  return {
    load(root) {
      sync(opts.now());
      frames = [{ id: '', items: root, at: 0 }];
      begin(0);
    },

    tick(now) {
      sync(now);
      return snapshot();
    },

    press(tPress) {
      const t = sync(opts.now());
      const tp = Number.isFinite(tPress) ? Math.min(tPress, t) : t;
      // Only the run on screen now can be pressed: a press from before it began saw a screen that is gone.
      const idx = litAt(run, tp);
      const hit = idx === null ? null : run.items[idx];
      if (hit && idx !== null && hit.children && hit.children.length > 0) {
        frames.push({ id: hit.id, items: hit.children, at: idx });
        resume();
        return { selected: hit, descended: true };
      }
      if (hit && hit.kind !== 'group') {
        frames = [frames[0]];
        resume();
        return { selected: hit, descended: false };
      }
      if (paused) resume();
      return { selected: null, descended: false };
    },

    back(): BackResult {
      sync(opts.now());
      paused = false;
      if (frames.length > 1) {
        const left = frames.pop() as Frame;
        begin(left.at);
        return 'up';
      }
      begin(0);
      return 'undo';
    },

    pause() {
      sync(opts.now());
      paused = true;
      run.stop = Math.min(run.stop, latest);
    },

    state: snapshot,

    historyAt(t) {
      let cur = latest;
      const n = opts.now();
      if (n > cur) cur = n;
      if (!(t <= cur && t >= cur - SCAN_HISTORY_MS)) return null;
      for (let i = runs.length - 1; i >= 0; i--) {
        const r = runs[i];
        if (t < r.start || t >= r.end) continue;
        const k = litAt(r, t);
        return k === null ? null : { itemId: r.items[k].id, level: [...r.path] };
      }
      return null;
    },
  };
}
