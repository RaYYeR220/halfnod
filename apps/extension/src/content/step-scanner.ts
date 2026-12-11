import { SCAN_HISTORY_MS, type BackResult, type ScanItem, type ScanState, type Scanner } from '@halfnod/engine';

/** A scanner moved by hand (two switches): next() moves the highlight, press() selects it. */
export interface SteppedScanner extends Scanner {
  next(): void;
}

interface Frame {
  id: string;
  items: ScanItem[];
  at: number;
}

/** Same contract as the engine scanner, but the highlight only moves on next(); time plays no part. */
export function createStepScanner(opts: { now: () => number }): SteppedScanner {
  let frames: Frame[] = [{ id: '', items: [], at: 0 }];
  let index = 0;
  let paused = false;
  let startedAt = opts.now();
  const history: { t: number; itemId: string; level: string[] }[] = [];

  const level = (): ScanItem[] => frames[frames.length - 1].items;
  const path = (): string[] => frames.slice(1).map((f) => f.id);
  const remember = (): void => {
    const item = level()[index];
    const t = opts.now();
    if (item) history.push({ t, itemId: item.id, level: path() });
    while (history.length > 0 && history[0].t < t - SCAN_HISTORY_MS) history.shift();
  };
  const begin = (at: number): void => {
    index = level().length === 0 ? 0 : Math.min(at, level().length - 1);
    startedAt = opts.now();
    remember();
  };

  const state = (): ScanState => ({ path: path(), level: level(), index: level().length === 0 ? -1 : index, paused, startedAt });

  return {
    load(root) {
      frames = [{ id: '', items: root, at: 0 }];
      begin(0);
    },
    tick: () => state(),
    next() {
      const n = level().length;
      if (n === 0) return;
      if (paused) {
        paused = false;
        return;
      }
      index = (index + 1) % n;
      remember();
    },
    press() {
      if (paused) {
        paused = false;
        return { selected: null, descended: false };
      }
      const hit = level()[index];
      if (!hit) return { selected: null, descended: false };
      if (hit.children && hit.children.length > 0) {
        frames.push({ id: hit.id, items: hit.children, at: index });
        begin(0);
        return { selected: hit, descended: true };
      }
      if (hit.kind === 'group') return { selected: null, descended: false };
      frames = [frames[0]];
      begin(0);
      return { selected: hit, descended: false };
    },
    back(): BackResult {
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
      paused = true;
    },
    state,
    historyAt(t) {
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i].t <= t) return { itemId: history[i].itemId, level: [...history[i].level] };
      }
      return null;
    },
  };
}
