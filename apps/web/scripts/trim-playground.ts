/**
 * Trims the playground pack in apps/web/public/playground to what /play reads, and stamps it with the
 * benchmark's measured costs so the page never computes a number it shows as "measured".
 *
 *   node apps/web/scripts/trim-playground.ts            (Node 24 runs the TypeScript as is)
 *
 * Input: the pack as bench/py/playground_pack.py and `pnpm -F bench run` leave it (full elements, three
 * prediction regimes), or an already trimmed pack (the script is idempotent), plus
 * bench/results/v2/test_website.json (per-step costs) and bench/results/v2/playground_tasks.json (per task).
 *
 * Output, per task.json: elements cut to the scan candidates and the gold targets with the fields /play
 * uses; only the say-goal predictions (the regime of the measured Halfnod column, with the full probability
 * vector that scripts/playground-probs.ts adds); per-step and per-task
 * measured costs; blur rectangles for screenshots that show a person. index.json gets the per-task costs.
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inFilter } from '../../../packages/engine/src/rank/filter.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PACK = join(ROOT, 'apps', 'web', 'public', 'playground');
const STEPS_FILE = 'bench/results/v2/test_website.json';
const TASKS_FILE = 'bench/results/v2/playground_tasks.json';
/** The measured Halfnod column: the scan tree with the short goal said once on the phone. */
const HALFNOD = 'halfnod_tree_saygoal_voice';
const ROWCOL = 'rowcol';
const FORMAT = 'halfnod-play/1';

type BBox = [number, number, number, number];
type Op = 'CLICK' | 'TYPE' | 'SELECT';

interface El {
  id: string;
  tag: string;
  text: string;
  role?: string;
  label?: string;
  placeholder?: string;
  inputType?: string;
  name?: string;
  href?: string;
  bbox: BBox;
  clickable: boolean;
}

interface RawStep {
  step: number;
  op: Op;
  value: string;
  target: string[];
  els: El[];
  [k: string]: unknown;
}

interface RawCard {
  kind: 'element' | 'macro';
  label: string;
  elId: string;
  op: Op;
  value?: string;
  actions?: { elId: string; op: Op; value?: string }[];
}

interface RawPrediction {
  step: number;
  status: string;
  goal: string | null;
  deck: RawCard[];
  probs: Record<string, number>;
  values: Record<string, string[]>;
  /** Every candidate's probability, in candidate order (scripts/playground-probs.ts). */
  p?: number[];
  model?: string;
  createdAt?: string;
}

/**
 * Screenshot areas that show a person, in page pixels (1280 wide). On tripadvisor the crawl's account avatar
 * sits in the header; step 1 of the hero task also shows a guide author's byline. Same rectangles as the
 * landing finalist (design/finalists/v04/data.js).
 */
const REDACT: Record<string, Record<number, BBox[]>> = {
  '634c62b6-b86e-4537-86ff-211ee85f7090': {
    0: [[1076, 166, 50, 50]],
    1: [
      [1076, 166, 50, 50],
      [326, 400, 384, 22],
    ],
    2: [[1076, 166, 50, 50]],
    3: [[1076, 166, 50, 50]],
    4: [[1076, 166, 50, 50]],
    5: [[1076, 6, 50, 50]],
  },
};

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

const isCandidate = (el: El): boolean => inFilter(el) && el.bbox[2] > 0 && el.bbox[3] > 0;

function slimEl(el: El): El {
  const out: El = { id: el.id, tag: el.tag, text: el.text ?? '', bbox: el.bbox, clickable: Boolean(el.clickable) };
  for (const k of ['role', 'label', 'placeholder', 'inputType', 'name'] as const) {
    const v = el[k];
    if (typeof v === 'string' && v !== '') out[k] = v;
  }
  return out;
}

function slimCard(c: RawCard): RawCard {
  const out: RawCard = { kind: c.kind, label: c.label, elId: c.elId, op: c.op };
  if (c.value !== undefined) out.value = c.value;
  if (c.actions) out.actions = c.actions.map((a) => ({ elId: a.elId, op: a.op, ...(a.value !== undefined ? { value: a.value } : {}) }));
  return out;
}

const stepsDoc = readJson<{ iteration: string; model: string; createdAt: string; code: string; steps: { columns: string[]; rows: unknown[][] } }>(
  join(ROOT, STEPS_FILE),
);
const tasksDoc = readJson<{ iteration: string; model: string; createdAt: string; columns: string[]; rows: unknown[][] }>(join(ROOT, TASKS_FILE));
const sc = (name: string): number => {
  const i = stepsDoc.steps.columns.indexOf(name);
  if (i < 0) throw new Error(`${STEPS_FILE}: no column ${name}`);
  return i;
};
const tc = (name: string): number => {
  const i = tasksDoc.columns.indexOf(name);
  if (i < 0) throw new Error(`${TASKS_FILE}: no column ${name}`);
  return i;
};

const stepCost = new Map<string, { rowcol: number; halfnod: number; unreachable: string | null }>();
for (const r of stepsDoc.steps.rows) {
  stepCost.set(`${r[sc('taskId')]}#${r[sc('step')]}`, {
    rowcol: r[sc(ROWCOL)] as number,
    halfnod: r[sc(HALFNOD)] as number,
    unreachable: (r[sc('unreachable')] as string | null) ?? null,
  });
}
const taskRow = new Map(tasksDoc.rows.map((r) => [r[tc('taskId')] as string, r]));

const indexPath = join(PACK, 'index.json');
const index = readJson<{ source: string; split: string; revision: string; tasks: Record<string, unknown>[]; [k: string]: unknown }>(indexPath);
let total = 0;

for (const entry of index.tasks) {
  const id = entry.taskId as string;
  const file = join(PACK, id, 'task.json');
  const task = readJson<Record<string, unknown> & { steps: RawStep[]; predictionsSaygoal?: RawPrediction[]; shots: Record<string, unknown>[] }>(file);
  const row = taskRow.get(id);
  if (!row) throw new Error(`${TASKS_FILE}: no row for task ${id}`);
  if (!task.predictionsSaygoal) throw new Error(`${id}: no predictionsSaygoal (run the bench on the playground first)`);

  const steps = task.steps.map((s) => {
    const cost = stepCost.get(`${id}#${s.step}`);
    if (!cost) throw new Error(`${STEPS_FILE}: no row for ${id} step ${s.step}`);
    const targets = new Set(s.target);
    return {
      step: s.step,
      op: s.op,
      value: s.value,
      target: s.target,
      bench: cost,
      els: s.els.filter((el) => isCandidate(el) || targets.has(el.id)).map(slimEl),
    };
  });
  const preds = task.predictionsSaygoal.map((p) => ({
    step: p.step,
    status: p.status,
    goal: p.goal,
    deck: p.deck.map(slimCard),
    probs: p.probs,
    values: p.values,
    ...(p.p ? { p: p.p } : {}),
  }));
  const model = task.predictionsSaygoal.find((p) => p.model)?.model ?? stepsDoc.model;
  const shots = task.shots.map((s) => {
    const redact = REDACT[id]?.[s.step as number];
    const { redact: _old, ...rest } = s;
    return redact ? { ...rest, redact } : rest;
  });
  const bench = {
    file: STEPS_FILE,
    tasksFile: TASKS_FILE,
    iteration: stepsDoc.iteration,
    model,
    createdAt: stepsDoc.createdAt,
    code: stepsDoc.code,
    method: HALFNOD,
    rowcol: row[tc(ROWCOL)] as number,
    halfnod: row[tc(HALFNOD)] as number,
    linear: row[tc('linear')] as number,
    unreachableSteps: row[tc('unreachableSteps')] as number,
  };
  const sum = (k: 'rowcol' | 'halfnod') => steps.reduce((a, s) => a + s.bench[k], 0);
  const say = task.sayGoal as { voiceSteps: number };
  if (sum('rowcol') !== bench.rowcol || sum('halfnod') + say.voiceSteps !== bench.halfnod) {
    throw new Error(`${id}: per-step costs do not add up to the per-task costs`);
  }

  const out = {
    format: FORMAT,
    taskId: id,
    task: task.task,
    website: task.website,
    domain: task.domain,
    nSteps: task.nSteps,
    source: task.source,
    revision: task.revision,
    sayGoal: task.sayGoal,
    bench,
    shots,
    steps,
    predictionsSaygoal: preds,
  };
  writeFileSync(file, `${JSON.stringify(out)}\n`);
  Object.assign(entry, {
    unreachableSteps: bench.unreachableSteps,
    bench: { rowcol: bench.rowcol, halfnod: bench.halfnod },
  });
  const size = readdirSync(join(PACK, id)).reduce((a, f) => a + statSync(join(PACK, id, f)).size, 0);
  total += size;
  console.log(`${id}  ${String(task.website).padEnd(16)} ${(size / 1e3).toFixed(0).padStart(5)} kB`);
}

index.format = FORMAT;
index.bench = {
  file: TASKS_FILE,
  iteration: tasksDoc.iteration,
  model: tasksDoc.model,
  createdAt: tasksDoc.createdAt,
  halfnod: HALFNOD,
  rowcol: ROWCOL,
};
writeFileSync(indexPath, `${JSON.stringify(index, null, 1)}\n`);
console.log(`trimmed ${index.tasks.length} tasks, ${(total / 1e6).toFixed(2)} MB`);
