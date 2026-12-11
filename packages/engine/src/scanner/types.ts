/** 'value': a confident action that also types or chooses a value (or a model macro), shown above the page tree. */
export type ItemKind = 'deck' | 'value' | 'element' | 'group' | 'chip' | 'key' | 'command';

/** One scan position. Items with non-empty `children` are groups the scanner descends into. */
export interface ScanItem {
  id: string;
  kind: ItemKind;
  label: string;
  elId?: string;
  children?: ScanItem[];
  payload?: unknown;
}

export type Mode = 'halfnod' | 'rowcol';

export interface ScannerOptions {
  /** Time each item stays highlighted. */
  intervalMs: number;
  /** Full loops over a level without a press before scanning pauses; default 3. 0 or Infinity never pauses. */
  loopsBeforePause?: number;
  /** Clock for actions that carry no time of their own (load, press handling, back, pause). */
  now: () => number;
}

export interface ScanState {
  /** Ids of the groups descended into, from the top level down. */
  path: string[];
  /** Items of the current level. */
  level: ScanItem[];
  /** Highlighted position in `level`; while paused, the position scanning resumes from; -1 for an empty level. */
  index: number;
  paused: boolean;
  /** When the current scan of this level began; highlight boundaries fall on startedAt + k·intervalMs. */
  startedAt: number;
}

/** What back() did: went up one level, or, at the top level, asks the caller to undo its last action. */
export type BackResult = 'up' | 'undo';

export interface Scanner {
  /** Replaces the menu: path resets to the top level, scanning restarts at index 0. The paused flag is kept. */
  load(root: ScanItem[]): void;
  /** Brings the scanner to time `now`: moves the highlight and pauses after loopsBeforePause loops. */
  tick(now: number): ScanState;
  /**
   * Handles a press that happened at `tPress` (possibly reported late). It resolves to what was highlighted at
   * tPress: a group is descended into (`selected` = the group, `descended` = true), a leaf is returned and
   * scanning goes back to the top level. A press while paused only resumes scanning.
   */
  press(tPress: number): { selected: ScanItem | null; descended: boolean };
  /** Up one level, highlighting the group just left; at the top level returns 'undo'. Resumes scanning. */
  back(): BackResult;
  /** Stops the highlight until the next press. */
  pause(): void;
  state(): ScanState;
  /** Highlighted item and its level path at time t, within the last SCAN_HISTORY_MS; null if nothing was lit. */
  historyAt(t: number): { itemId: string; level: string[] } | null;
}
