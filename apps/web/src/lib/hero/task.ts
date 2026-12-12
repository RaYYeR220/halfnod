import raw from '../../data/hero-task.json';

/** [x, y, w, h] in page pixels of a 1280 px wide page. */
export type Box = readonly [number, number, number, number];
/** How the goal was given: a short goal said once, or the whole task sentence known in advance. */
export type Regime = 'say' | 'full';

/** A group (or a single element) the highlight can light. */
export interface ScanItem {
  b: Box;
  n: number;
  l: string;
}

export interface RegimeStep {
  /** The model's probability per element id. */
  p: Readonly<Record<string, number>>;
  /** Its likeliest elements. */
  top: readonly string[];
  /** The scan tree along the way to the target; `at` is the item to press on each level. */
  levels: readonly { at: number; kids: readonly ScanItem[] }[];
  reach: number;
  steps: number;
  /** Value cards offered once the field is reached. */
  chips?: readonly string[];
}

export interface HeroStep {
  step: number;
  op: 'CLICK' | 'TYPE';
  value: string;
  action: string;
  field: string;
  shot: string;
  shotH: number;
  target: Box;
  /** Row-column steps for this action, and the part of them spent typing. */
  rowcol: number;
  rcEntry: number;
  rc: { seq: readonly { k: string; b: Box; l: string }[]; reach: number };
  /** [id, x, y, w, h] of every element the scanner can reach near the target. */
  els: readonly (readonly [string, number, number, number, number])[];
  labels: Readonly<Record<string, string>>;
  reg: Readonly<Record<Regime, RegimeStep>>;
}

export interface HeroTask {
  taskId: string;
  task: string;
  website: string;
  sayGoal: string;
  fullGoal: string;
  /** Steps to say the goal: start and stop dictation. */
  dictation: number;
  steps: readonly HeroStep[];
  totals: { rowcol: number; say: number; full: number; linear: number; nogoal: number };
}

/** One real Mind2Web task with the boxes, probabilities and scan trees the benchmark measured. */
export const HERO = raw as unknown as HeroTask;
