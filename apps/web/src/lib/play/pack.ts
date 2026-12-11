import { inFilter, type BBox, type El, type Op } from '@halfnod/engine';

/** The playground pack (public/playground), as apps/web/scripts/trim-playground.ts writes it. */

export interface Shot {
  step: number;
  file: string;
  /** Size of the cropped screenshot in page pixels (the page is 1280 wide). */
  width: number;
  height: number;
  /** Height of the whole page the elements were measured on. */
  pageHeight: number;
  /** Areas blurred on screen because they show a person. */
  redact?: BBox[];
}

/** Measured per-step costs from the benchmark (scan steps). */
export interface StepBench {
  rowcol: number;
  halfnod: number;
  /** Why the target is not one scannable item, or null. Such a step is charged the same for every method. */
  unreachable: string | null;
}

export interface PackStep {
  step: number;
  op: Op;
  value: string;
  target: string[];
  bench: StepBench;
  /** The scan candidates and the gold targets, in page order. */
  els: El[];
}

export interface PackCard {
  kind: 'element' | 'macro';
  label: string;
  elId: string;
  op: Op;
  value?: string;
  actions?: { elId: string; op: Op; value?: string }[];
}

/** The model's answer for a step with the short goal: blended probabilities (top 40), values, the deck. */
export interface PackPrediction {
  step: number;
  status: string;
  goal: string | null;
  deck: PackCard[];
  probs: Record<string, number>;
  values: Record<string, string[]>;
  /** Every candidate's blended probability, in candidate order (the top 40 alone change the scan tree). */
  p?: number[];
}

export interface TaskBench {
  file: string;
  tasksFile: string;
  iteration: string;
  model: string;
  createdAt: string;
  code: string;
  method: string;
  rowcol: number;
  halfnod: number;
  linear: number;
  unreachableSteps: number;
}

export interface SayGoal {
  text: string;
  typedSteps: number;
  voiceSteps: number;
}

export interface PackTask {
  format: string;
  taskId: string;
  task: string;
  website: string;
  domain: string;
  nSteps: number;
  source: string;
  revision: string;
  sayGoal: SayGoal;
  bench: TaskBench;
  shots: Shot[];
  steps: PackStep[];
  predictionsSaygoal: PackPrediction[];
}

export interface PackIndexTask {
  taskId: string;
  task: string;
  website: string;
  domain: string;
  nSteps: number;
  ops: Op[];
  unreachableSteps: number;
  bench: { rowcol: number; halfnod: number };
}

export interface PackIndex {
  source: string;
  split: string;
  revision: string;
  tasks: PackIndexTask[];
}

export const HERO_TASK_ID = '634c62b6-b86e-4537-86ff-211ee85f7090';
export const PACK_BASE = '/playground';

// ---------------------------------------------------------------------------
// One step, ready to scan

export interface MacroAction {
  idx: number;
  op: Op;
  value?: string;
}

export interface Macro {
  label: string;
  actions: MacroAction[];
}

export interface StepModel {
  /** 0-based position in the task. */
  index: number;
  op: Op;
  value: string;
  /** Scan candidates: the elements every method scans (interactive, with a visible box). */
  cands: El[];
  /** Candidate indices of the gold target(s); empty when the step is unreachable. */
  targets: number[];
  unreachable: string | null;
  /** Blended probability per candidate (from the full vector; without it, 0 outside the exported top 40). */
  probs: number[];
  /** The model's values per candidate index. */
  values: Record<number, string[]>;
  /** Model macros (2–3 actions) whose elements are all on the page. */
  macros: Macro[];
  bench: StepBench;
  shot: Shot;
  /** The target as the dataset has it, even when it is not a candidate (for the note on unreachable steps). */
  targetBox: BBox | null;
}

/** Every method scans the same items: elements that pass the interactive filter and have a visible box. */
export function isCandidate(el: El): boolean {
  return inFilter(el) && el.bbox[2] > 0 && el.bbox[3] > 0;
}

/** The benchmark's reachability rule (bench/src/methods.ts reachability). */
export function reachability(step: Pick<PackStep, 'target' | 'els'>, cands: El[]): { targets: number[]; reason: string | null } {
  if (step.target.length === 0) return { targets: [], reason: 'empty_target' };
  const ids = new Set(step.target);
  const targets: number[] = [];
  cands.forEach((el, i) => {
    if (ids.has(el.id)) targets.push(i);
  });
  if (targets.length > 0) return { targets, reason: null };
  const raw = step.els.filter((el) => ids.has(el.id));
  if (raw.length === 0) return { targets, reason: 'missing' };
  if (!raw.some(inFilter)) return { targets, reason: 'outside_filter' };
  return { targets, reason: 'zero_size' };
}

export function prepareStep(task: PackTask, index: number): StepModel {
  const step = task.steps[index];
  if (!step) throw new RangeError(`task ${task.taskId} has no step ${index}`);
  const cands = step.els.filter(isCandidate);
  const reach = reachability(step, cands);
  const at = new Map(cands.map((el, i) => [el.id, i]));
  const pred = task.predictionsSaygoal.find((p) => p.step === step.step);
  const ok = pred && pred.status === 'ok' ? pred : null;
  const full = pred?.p && pred.p.length === cands.length ? pred.p : null;
  const probs = cands.map((el, i) => {
    const p = full ? full[i] : pred?.probs[el.id];
    return typeof p === 'number' && Number.isFinite(p) && p > 0 ? p : 0;
  });
  const values: Record<number, string[]> = {};
  for (const [elId, vs] of Object.entries(ok?.values ?? {})) {
    const i = at.get(elId);
    if (i !== undefined && Array.isArray(vs)) values[i] = vs.filter((v) => typeof v === 'string');
  }
  const macros: Macro[] = [];
  for (const card of ok?.deck ?? []) {
    if (card.kind !== 'macro' || !card.actions || card.actions.length < 2) continue;
    const actions = card.actions.map((a) => ({ idx: at.get(a.elId), op: a.op, value: a.value }));
    if (actions.some((a) => a.idx === undefined)) continue;
    macros.push({
      label: card.label,
      actions: actions.map((a) => (a.value === undefined ? { idx: a.idx as number, op: a.op } : { idx: a.idx as number, op: a.op, value: a.value })),
    });
  }
  const shot = task.shots.find((s) => s.step === step.step) ?? task.shots[index];
  const raw = step.els.find((el) => step.target.includes(el.id));
  return {
    index,
    op: step.op,
    value: step.value,
    cands,
    targets: reach.targets,
    unreachable: reach.reason,
    probs,
    values,
    macros,
    bench: step.bench,
    shot,
    targetBox: raw ? raw.bbox : null,
  };
}

export async function loadIndex(fetchImpl: typeof fetch = fetch): Promise<PackIndex> {
  const res = await fetchImpl(`${PACK_BASE}/index.json`);
  if (!res.ok) throw new Error(`playground index: ${res.status}`);
  return (await res.json()) as PackIndex;
}

export async function loadTask(taskId: string, fetchImpl: typeof fetch = fetch): Promise<PackTask> {
  if (!/^[0-9a-f-]{36}$/.test(taskId)) throw new Error(`not a task id: ${taskId}`);
  const res = await fetchImpl(`${PACK_BASE}/${taskId}/task.json`);
  if (!res.ok) throw new Error(`playground task ${taskId}: ${res.status}`);
  return (await res.json()) as PackTask;
}

export function shotUrl(taskId: string, shot: Shot): string {
  return `${PACK_BASE}/${taskId}/${shot.file}`;
}

/** Tasks grouped by site (in order of first appearance), the given task's group and the task itself first. */
export function groupBySite(tasks: PackIndexTask[], first: string = HERO_TASK_ID): { site: string; tasks: PackIndexTask[] }[] {
  const lead = tasks.find((t) => t.taskId === first);
  const ordered = lead ? [lead, ...tasks.filter((t) => t !== lead)] : tasks;
  const groups = new Map<string, PackIndexTask[]>();
  for (const t of ordered) {
    const list = groups.get(t.website) ?? [];
    list.push(t);
    groups.set(t.website, list);
  }
  return [...groups.entries()].map(([site, list]) => ({ site, tasks: list }));
}
