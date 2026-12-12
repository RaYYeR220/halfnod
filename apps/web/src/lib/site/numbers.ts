/**
 * Every number the site shows, built from the result files. `scripts/site-data.ts` writes the outcome to
 * src/data/site-numbers.json; pages import that file and nothing else, so no number is typed into markup.
 */
import { parseField, type FieldFile, type FieldResults, type PhoneLatency } from './field';

export type Op = 'CLICK' | 'TYPE' | 'SELECT';
export const OPS: readonly Op[] = ['CLICK', 'TYPE', 'SELECT'];

/** The scanning methods the site talks about, with their ids in the result files. */
export const METHODS = {
  linear: 'linear',
  rowcol: 'rowcol',
  pageCues: 'tree_prior',
  noGoal: 'halfnod_tree_nogoal',
  spoken: 'halfnod_tree_saygoal_voice',
  full: 'halfnod_tree_fullgoal',
  typed: 'halfnod_tree_saygoal_typed',
  suggested: 'halfnod_tree_pickgoal',
  deckNoGoal: 'halfnod_deck_nogoal',
  deckSpoken: 'halfnod_deck_saygoal_voice',
  deckFull: 'halfnod_deck_fullgoal',
} as const;
export type MethodKey = keyof typeof METHODS;

export interface MethodNumbers {
  /** Scan steps per task, every step counted. */
  mean: number;
  median: number;
  /** Row-column mean ÷ this mean: how many times fewer steps. Below 1 it is worse. */
  timesFewer: number;
  presses: number;
  /** Expected steps per task with mistimed presses. */
  noisyLow: number;
  noisy: number;
  /** Only the steps whose target a scanner can reach as an item. */
  reachable: { mean: number; timesFewer: number };
  /** Steps per action, over reachable steps. */
  perOp: Record<Op, { mean: number; median: number }>;
  /** Where a task's steps go. Clicks include the steps charged for unreachable targets. */
  parts: { goal: number; click: number; type: number; select: number };
}

export interface LiveRunNumbers {
  completed: boolean;
  steps: number;
  presses: number;
  seconds: number;
}

export interface SiteNumbers {
  benchmark: {
    split: string;
    model: string;
    code: string;
    date: string;
    tasks: number;
    steps: number;
    sites: number;
    opCounts: Record<Op, number>;
    methods: Record<MethodKey, MethodNumbers>;
    unreachable: { steps: number; share: number; tasks: number; stepsPerTask: number };
    noise: { low: number; high: number; undoSteps: number };
    goal: { spokenSteps: number; typedSteps: number; typedPresses: number; words: number };
    completionWords: number;
    deckCards: number;
    valueCardThreshold: number;
    maxControls: number;
  };
  /** The split the one tuned setting was chosen on. */
  tuning: { split: string; tasks: number; steps: number; methods: Record<MethodKey, { mean: number; timesFewer: number }> };
  hero: { taskId: string; task: string; website: string; actions: number; rowcol: number; linear: number; noGoal: number; spoken: number; full: number };
  pilot: {
    steps: number;
    split: string;
    chosen: string;
    maxMedianMs: number;
    ranker: { r1: number; r3: number; treeSteps: number };
    models: { id: string; r1: number; r3: number; treeSteps: number; parsed: number; medianMs: number; usd: number }[];
  };
  live: {
    label: string;
    tasks: { id: string; site: string; task: string; actions: number; rowcol: LiveRunNumbers; halfnod: LiveRunNumbers; modelMedianMs: number | null }[];
    both: { tasks: number; timesFewer: number; rowcol: Omit<LiveRunNumbers, 'completed'>; halfnod: Omit<LiveRunNumbers, 'completed'> };
  };
  field: FieldResults | null;
  phone: PhoneLatency[] | null;
}

export interface Inputs {
  website: unknown;
  task: unknown;
  playground: unknown;
  pilot: unknown;
  live: unknown;
  fieldFiles: readonly FieldFile[];
  /** The task the landing replays and the totals its data was exported with. */
  hero: { taskId: string; totals: { rowcol: number; say: number; full: number; linear: number; nogoal: number } };
}

// ---------------------------------------------------------------------------
// Reading values: a missing or odd value stops the build, never renders as a blank.

type Path = readonly (string | number)[];

function at(root: unknown, name: string, path: Path): unknown {
  let cur = root;
  for (const k of path) {
    if (cur === null || typeof cur !== 'object') throw new Error(`${name}: ${path.join('.')} not found`);
    cur = (cur as Record<string | number, unknown>)[k];
  }
  if (cur === undefined) throw new Error(`${name}: ${path.join('.')} not found`);
  return cur;
}

function reader(root: unknown, name: string) {
  return {
    num(...path: Path): number {
      const v = at(root, name, path);
      if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${name}: ${path.join('.')} is not a number`);
      return v;
    },
    text(...path: Path): string {
      const v = at(root, name, path);
      if (typeof v !== 'string') throw new Error(`${name}: ${path.join('.')} is not a string`);
      return v;
    },
    list<T = unknown>(...path: Path): T[] {
      const v = at(root, name, path);
      if (!Array.isArray(v)) throw new Error(`${name}: ${path.join('.')} is not a list`);
      return v as T[];
    },
    keys(...path: Path): string[] {
      const v = at(root, name, path);
      if (v === null || typeof v !== 'object') throw new Error(`${name}: ${path.join('.')} is not an object`);
      return Object.keys(v);
    },
  };
}

const round = (x: number, digits: number): number => Number(x.toFixed(digits));
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0);

function mapKeys<T>(f: (id: string) => T): Record<MethodKey, T> {
  return Object.fromEntries(Object.entries(METHODS).map(([k, id]) => [k, f(id)])) as Record<MethodKey, T>;
}
const perOp = <T>(f: (op: Op) => T) => Object.fromEntries(OPS.map((op) => [op, f(op)])) as Record<Op, T>;

// ---------------------------------------------------------------------------

function heroNumbers(playground: unknown, hero: Inputs['hero']): SiteNumbers['hero'] {
  const r = reader(playground, 'playground_tasks.json');
  const columns = r.list<string>('columns');
  const row = r.list<unknown[]>('rows').find((x) => x[columns.indexOf('taskId')] === hero.taskId);
  if (!row) throw new Error(`playground_tasks.json: no row for the hero task ${hero.taskId}`);
  const cell = (c: string): unknown => {
    const i = columns.indexOf(c);
    if (i < 0) throw new Error(`playground_tasks.json: no column ${c}`);
    return row[i];
  };
  const n = (c: string): number => {
    const v = cell(c);
    if (typeof v !== 'number') throw new Error(`playground_tasks.json: ${c} of the hero task is not a number`);
    return v;
  };
  const out = {
    taskId: hero.taskId,
    task: String(cell('task')),
    website: String(cell('website')),
    actions: n('nSteps'),
    rowcol: n(METHODS.rowcol),
    linear: n(METHODS.linear),
    noGoal: n(METHODS.noGoal),
    spoken: n(METHODS.spoken),
    full: n(METHODS.full),
  };
  const t = hero.totals;
  const same = t.rowcol === out.rowcol && t.say === out.spoken && t.full === out.full && t.linear === out.linear && t.nogoal === out.noGoal;
  if (!same) throw new Error('the hero replay (src/data/hero-task.json) no longer matches playground_tasks.json');
  return out;
}

function liveNumbers(live: unknown): SiteNumbers['live'] {
  const r = reader(live, 'live-bench.json');
  const n = r.list('tasks').length;
  const run = (i: number, mode: 'rowcol' | 'halfnod'): LiveRunNumbers => ({
    completed: at(live, 'live-bench.json', ['tasks', i, 'runs', mode, 'completed']) === true,
    steps: r.num('tasks', i, 'runs', mode, 'steps'),
    presses: r.num('tasks', i, 'runs', mode, 'presses'),
    seconds: r.num('tasks', i, 'runs', mode, 'seconds'),
  });
  const tasks = Array.from({ length: n }, (_, i) => {
    const ms = at(live, 'live-bench.json', ['tasks', i, 'runs', 'halfnod', 'ai', 'medianMs']);
    return {
      id: r.text('tasks', i, 'id'),
      site: r.text('tasks', i, 'site'),
      task: r.text('tasks', i, 'task'),
      actions: r.list('tasks', i, 'gold').length,
      rowcol: run(i, 'rowcol'),
      halfnod: run(i, 'halfnod'),
      modelMedianMs: typeof ms === 'number' ? ms : null,
    };
  });
  const both = tasks.filter((t) => t.rowcol.completed && t.halfnod.completed);
  const total = (mode: 'rowcol' | 'halfnod') => ({
    steps: sum(both.map((t) => t[mode].steps)),
    presses: sum(both.map((t) => t[mode].presses)),
    seconds: round(sum(both.map((t) => t[mode].seconds)), 1),
  });
  const rowcol = total('rowcol');
  const halfnod = total('halfnod');
  return { label: r.text('label'), tasks, both: { tasks: both.length, timesFewer: round(rowcol.steps / halfnod.steps, 4), rowcol, halfnod } };
}

function pilotNumbers(pilot: unknown): SiteNumbers['pilot'] {
  const r = reader(pilot, 'pilot.json');
  const limit = /median_ms <= (\d+)/.exec(r.text('rule'));
  if (!limit) throw new Error('pilot.json: rule has no latency limit');
  return {
    steps: r.num('steps'),
    split: r.text('split'),
    chosen: r.text('recommended'),
    maxMedianMs: Number(limit[1]),
    ranker: { r1: r.num('feature', 'R@1'), r3: r.num('feature', 'R@3'), treeSteps: r.num('feature', 'mean_tree_steps') },
    models: r.keys('models').map((id) => ({
      id,
      r1: r.num('models', id, 'R@1'),
      r3: r.num('models', id, 'R@3'),
      treeSteps: r.num('models', id, 'mean_tree_steps'),
      parsed: r.num('models', id, 'parse_ok_rate'),
      medianMs: r.num('models', id, 'median_ms'),
      usd: r.num('models', id, 'usd'),
    })),
  };
}

export function buildSiteNumbers(inputs: Inputs): SiteNumbers {
  const w = reader(inputs.website, 'test_website.json');
  const t = reader(inputs.task, 'test_task.json');
  const ratio = (src: typeof w, id: string, scope: 'all' | 'reachable') => src.num('methods', id, 'vsRowcol', scope, 'ratioOfMeans');
  const steps = w.num('counts', 'steps');
  const unreachable = w.num('counts', 'unreachable', 'total');
  const { field, phone } = parseField(inputs.fieldFiles);
  return {
    benchmark: {
      split: w.text('split'),
      model: w.text('model'),
      code: w.text('code'),
      date: w.text('createdAt').slice(0, 10),
      tasks: w.num('counts', 'tasks'),
      steps,
      sites: new Set(w.list<{ website?: string }>('tasks').map((x) => x.website)).size,
      opCounts: perOp((op) => w.num('methods', METHODS.rowcol, 'perOp', op, 'reachable', 'n')),
      methods: mapKeys((id) => ({
        mean: w.num('methods', id, 'perTask', 'all', 'mean'),
        median: w.num('methods', id, 'perTask', 'all', 'median'),
        timesFewer: ratio(w, id, 'all'),
        presses: w.num('methods', id, 'pressesPerTask', 'mean'),
        noisyLow: w.num('methods', id, 'noisyPerTask', 'e005', 'mean'),
        noisy: w.num('methods', id, 'noisyPerTask', 'e015', 'mean'),
        reachable: { mean: w.num('methods', id, 'perTask', 'reachable', 'mean'), timesFewer: ratio(w, id, 'reachable') },
        perOp: perOp((op) => ({
          mean: w.num('methods', id, 'perOp', op, 'reachable', 'mean'),
          median: w.num('methods', id, 'perOp', op, 'reachable', 'median'),
        })),
        parts: {
          goal: w.num('methods', id, 'breakdown', 'goal'),
          click: w.num('methods', id, 'breakdown', 'click'),
          type: w.num('methods', id, 'breakdown', 'type'),
          select: w.num('methods', id, 'breakdown', 'select'),
        },
      })),
      unreachable: {
        steps: unreachable,
        share: round(unreachable / steps, 4),
        tasks: w.num('counts', 'tasksWithUnreachable'),
        stepsPerTask: w.num('methods', METHODS.rowcol, 'breakdown', 'unreachable'),
      },
      noise: { low: w.num('config', 'noise', 'low', 'e'), high: w.num('config', 'noise', 'default', 'e'), undoSteps: w.num('config', 'noise', 'default', 'undo') },
      goal: {
        spokenSteps: w.num('config', 'shortGoal', 'voiceGoal', 'steps'),
        typedSteps: w.num('saygoal', 'typedSteps', 'mean'),
        typedPresses: w.num('saygoal', 'typedPresses', 'mean'),
        words: w.num('saygoal', 'words', 'mean'),
      },
      completionWords: w.num('config', 'shortGoal', 'completionK'),
      deckCards: w.num('config', 'deckK'),
      valueCardThreshold: w.num('config', 'tau', 'always'),
      maxControls: w.num('config', 'llmTopK'),
    },
    tuning: {
      split: t.text('split'),
      tasks: t.num('counts', 'tasks'),
      steps: t.num('counts', 'steps'),
      methods: mapKeys((id) => ({ mean: t.num('methods', id, 'perTask', 'all', 'mean'), timesFewer: ratio(t, id, 'all') })),
    },
    hero: heroNumbers(inputs.playground, inputs.hero),
    pilot: pilotNumbers(inputs.pilot),
    live: liveNumbers(inputs.live),
    field,
    phone,
  };
}
