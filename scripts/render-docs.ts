/**
 * Renders every number in the reviewer docs from the result files, so none of them is typed by hand.
 *
 *   pnpm docs          rewrites each <!-- numbers:NAME --> … <!-- /numbers:NAME --> block, and the
 *                      website's numbers file (site-data.ts)
 *   pnpm docs:check    exits 1 when a doc or the website's numbers no longer match the result files
 *   pnpm docs --list   prints every block name with its value and where it is read from
 *
 * Inputs: bench/results/v2/*.json (benchmark iteration 2), bench/results/*.json (iteration 1, the model
 * pilot, the ranker fit), field/live-bench.json (oracle presser on live sites) and, once they exist,
 * field/sessions/*.json (session-log exports and phone latency files from the field sessions).
 *
 * A block is either one fact (inline, a single line) or a table (multi-line). Every fact keeps the file
 * and JSON path it came from; the `sources` block lists them all.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncSiteData } from './site-data';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DOCS = ['README.md', 'CLAIMS.md', 'CHALLENGE_CHECKLIST.md', 'ITERATIONS.md', 'JUDGES.md', 'MOCKS.md'];
const SESSIONS_DIR = 'field/sessions';
const PENDING = 'not run yet: no sessions with people so far (live websites were run with a scripted presser, see Live websites)';

// ---------------------------------------------------------------------------
// Loading and reading values

interface Src {
  file: string;
  json: unknown;
}

function load(file: string): Src {
  return { file, json: JSON.parse(readFileSync(join(ROOT, file), 'utf8')) as unknown };
}

/** Path segments of `a.b["1.00"].c`. */
function segments(path: string): string[] {
  const out: string[] = [];
  for (const m of path.matchAll(/\["([^"]+)"\]|([^.[\]]+)/g)) out.push(m[1] ?? m[2]);
  return out;
}

function raw(src: Src, path: string): unknown {
  let cur: unknown = src.json;
  for (const k of segments(path)) {
    if (cur === null || typeof cur !== 'object') throw new Error(`${src.file}: ${path} not found (at ${k})`);
    cur = (cur as Record<string, unknown>)[k];
  }
  if (cur === undefined) throw new Error(`${src.file}: ${path} not found`);
  return cur;
}

function num(src: Src, path: string): number {
  const v = raw(src, path);
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${src.file}: ${path} is not a number`);
  return v;
}

function text(src: Src, path: string): string {
  const v = raw(src, path);
  if (typeof v !== 'string') throw new Error(`${src.file}: ${path} is not a string`);
  return v;
}

const ref = (src: Src, path: string): string => `\`${src.file}\` → \`${path}\``;

// ---------------------------------------------------------------------------
// Formatting

const f0 = (x: number): string => x.toFixed(0);
const f1 = (x: number): string => x.toFixed(1);
const f2 = (x: number): string => x.toFixed(2);
const f3 = (x: number): string => x.toFixed(3);
const times = (x: number): string => `${x.toFixed(2)}×`;
const pct = (fraction: number): string => `${(fraction * 100).toFixed(1)}%`;
const minutes = (seconds: number): string => (seconds / 60).toFixed(1);
const secs = (ms: number): string => (ms / 1000).toFixed(1);
const usd = (x: number): string => `$${x.toFixed(2)}`;
const range = (xs: number[], fmt: (x: number) => string): string => `${fmt(Math.min(...xs))}–${fmt(Math.max(...xs))}`;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function table(head: string[], align: ('l' | 'r')[], rows: string[][]): string {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(head), line(align.map((a) => (a === 'l' ? ':--' : '--:'))), ...rows.map(line)].join('\n');
}

// ---------------------------------------------------------------------------
// Facts and blocks

interface Fact {
  value: string;
  source: string;
}

const facts = new Map<string, Fact>();
const tables = new Map<string, () => string>();

function fact(name: string, value: string, source: string): void {
  if (facts.has(name) || tables.has(name)) throw new Error(`block ${name} is defined twice`);
  facts.set(name, { value, source });
}

function tableBlock(name: string, render: () => string): void {
  if (facts.has(name) || tables.has(name)) throw new Error(`block ${name} is defined twice`);
  tables.set(name, render);
}

/** A fact read straight from one path. */
function at(name: string, src: Src, path: string, fmt: (x: number) => string = f1): void {
  fact(name, fmt(num(src, path)), ref(src, path));
}

// ---------------------------------------------------------------------------
// Inputs

const W = load('bench/results/v2/test_website.json');
const T = load('bench/results/v2/test_task.json');
const W1 = load('bench/results/test_website.json');
const T1 = load('bench/results/test_task.json');
const PG = load('bench/results/v2/playground_tasks.json');
const PILOT = load('bench/results/pilot.json');
const RANKER = load('bench/results/ranker.json');
const LIVE = load('field/live-bench.json');

const task = (m: string) => `methods.${m}.perTask.all.mean`;
const vs = (m: string) => `methods.${m}.vsRowcol.all.ratioOfMeans`;
const sec = (m: string) => `methods.${m}.secondsPerTask["1.00"].mean`;

// ----- Benchmark scope

at('web-tasks', W, 'counts.tasks', f0);
at('web-steps', W, 'counts.steps', f0);
at('task-tasks', T, 'counts.tasks', f0);
at('task-steps', T, 'counts.steps', f0);
fact('model', `\`${text(W, 'model')}\``, ref(W, 'model'));
at('vocab-tasks', W, 'config.shortGoal.vocab.tasks', f0);
at('vocab-words', W, 'config.shortGoal.vocab.words', f0);
at('voice-entry-steps', W, 'config.shortGoal.voiceGoal.steps', f0);
at('tau', W, 'config.tau.always', f2);
at('deck-k', W, 'config.deckK', f0);
at('completion-k', W, 'config.shortGoal.completionK', f0);
at('noise-e', W, 'config.noise.default.e', f2);
at('noise-e-low', W, 'config.noise.low.e', f2);
at('noise-undo', W, 'config.noise.default.undo', f0);
at('llm-top-k', W, 'config.llmTopK', f0);

// ----- The ladder, test_website (W) and test_task (T)

const LADDER: { id: string; key: string; label: string; does: string }[] = [
  { id: 'rowcol', key: 'rc', label: 'Row-column scan (the usual default today)', does: 'presses when the right row, then the right item, is lit' },
  { id: 'tree_prior', key: 'prior', label: 'Scan tree on page cues only (no model, no goal)', does: 'same presses, items grouped by a goal-free ranking' },
  { id: 'halfnod_tree_nogoal', key: 'nogoal', label: 'Halfnod, no goal', does: 'just presses' },
  { id: 'halfnod_tree_saygoal_voice', key: 'voice', label: 'Halfnod, goal spoken on the phone', does: 'says a short goal once, then presses' },
  { id: 'halfnod_tree_fullgoal', key: 'full', label: 'Halfnod, whole task sentence given (upper bound)', does: 'nothing extra: the exact task text is handed over for free' },
  { id: 'halfnod_tree_saygoal_typed', key: 'typed', label: 'Halfnod, goal typed with the switch', does: 'types the short goal on the scanning keyboard, then presses' },
];

for (const { id, key } of LADDER) {
  at(`${key}-web`, W, task(id));
  at(`${key}-task`, T, task(id));
  at(`${key}-x-web`, W, vs(id), times);
  at(`${key}-x-task`, T, vs(id), times);
  fact(`${key}-min-web`, minutes(num(W, sec(id))), `${ref(W, sec(id))} ÷ 60`);
}

at('rc-reach-web', W, 'methods.rowcol.perTask.reachable.mean');
at('voice-reach-web', W, 'methods.halfnod_tree_saygoal_voice.perTask.reachable.mean');
at('voice-reach-x-web', W, 'methods.halfnod_tree_saygoal_voice.vsRowcol.reachable.ratioOfMeans', times);
at('voice-median-web', W, 'methods.halfnod_tree_saygoal_voice.perTask.all.median');
at('rc-median-web', W, 'methods.rowcol.perTask.all.median');
at('rc-presses-web', W, 'methods.rowcol.pressesPerTask.mean');
at('voice-presses-web', W, 'methods.halfnod_tree_saygoal_voice.pressesPerTask.mean');
at('typed-entry-web', W, 'saygoal.typedSteps.mean');
at('typed-entry-task', T, 'saygoal.typedSteps.mean');
at('typed-entry-presses-web', W, 'saygoal.typedPresses.mean');
at('short-goal-chars-web', W, 'saygoal.chars.mean');
at('short-goal-words-web', W, 'saygoal.words.mean');
at('pick-web', W, task('halfnod_tree_pickgoal'));
at('pick-jaccard-web', W, 'pickgoal.meanJaccard', f2);
at('pick-zero-web', W, 'pickgoal.zeroJaccardTasks', f0);
at('gated-voice-web', W, task('halfnod_gated_saygoal_voice'));
at('deck-voice-web', W, task('halfnod_deck_saygoal_voice'));
at('deck-nogoal-web', W, task('halfnod_deck_nogoal'));
at('ablation-voice-web', W, 'gate.sweep.saygoal_voice["tau:0.50"].mean');
{
  const paths = ['0.20', '0.30', '0.40', '0.50', '0.60'].map((t) => `gate.sweep.saygoal_voice["always:${t}"].mean`);
  fact('gate-sweep-voice-web', range(paths.map((p) => num(W, p)), f1), `${ref(W, 'gate.sweep.saygoal_voice["always:*"].mean')} over τ 0.20–0.60`);
}
at('gate-shown-voice-web', W, 'methods.halfnod_gated_saygoal_voice.gate.shown', pct);
at('gate-hit-voice-web', W, 'methods.halfnod_gated_saygoal_voice.gate.hitWhenShown', pct);

// Per action (reachable steps), noisy presser
for (const op of ['CLICK', 'TYPE', 'SELECT'] as const) {
  at(`n-${op.toLowerCase()}-web`, W, `methods.rowcol.perOp.${op}.reachable.n`, f0);
}
{
  const what = { CLICK: 'a click', TYPE: 'typing a value', SELECT: 'choosing from a list' };
  const parts = (['CLICK', 'TYPE', 'SELECT'] as const).map((op) => {
    const p = (m: string) => `methods.${m}.perOp.${op}.reachable.mean`;
    return `${what[op]} ${f1(num(W, p('rowcol')))} → ${f1(num(W, p('halfnod_tree_saygoal_voice')))}`;
  });
  fact('per-action-claim', `${parts.join(', ')} steps (row-column → Halfnod)`, `${ref(W, 'methods.{rowcol,halfnod_tree_saygoal_voice}.perOp.<op>.reachable.mean')}`);
}
fact('intervals', (raw(W, 'config.intervalsS') as number[]).map((x) => `${x} s`).join(', '), ref(W, 'config.intervalsS'));
fact('v2-code', `\`${text(W, 'code')}\``, ref(W, 'code'));
fact('v1-code', `\`${text(W1, 'code')}\``, ref(W1, 'code'));
at('rc-noisy-web', W, 'methods.rowcol.noisyPerTask.e015.mean');
at('voice-noisy-web', W, 'methods.halfnod_tree_saygoal_voice.noisyPerTask.e015.mean');

// Unreachable steps
at('unreach-web', W, 'counts.unreachable.total', f0);
at('unreach-task', T, 'counts.unreachable.total', f0);
fact('unreach-pct-web', pct(num(W, 'counts.unreachable.total') / num(W, 'counts.steps')), `${ref(W, 'counts.unreachable.total')} ÷ \`counts.steps\``);
fact('unreach-pct-task', pct(num(T, 'counts.unreachable.total') / num(T, 'counts.steps')), `${ref(T, 'counts.unreachable.total')} ÷ \`counts.steps\``);
at('unreach-tasks-web', W, 'counts.tasksWithUnreachable', f0);
at('unreach-charge-web', W, 'methods.rowcol.breakdown.unreachable');

// The leak found in iteration 1: gold targets outside the interactive filter, among steps that have a target
for (const [name, src] of [
  ['leak-pct-web', W],
  ['leak-pct-task', T],
] as const) {
  const outside = num(src, 'counts.unreachable.byReason.outside_filter');
  const withTarget = num(src, 'counts.steps') - num(src, 'counts.unreachable.byReason.empty_target');
  fact(name, pct(outside / withTarget), `${ref(src, 'counts.unreachable.byReason.outside_filter')} ÷ (\`counts.steps\` − \`counts.unreachable.byReason.empty_target\`)`);
}

// One concrete task from the playground pack
{
  const cols = raw(PG, 'columns') as string[];
  const rows = raw(PG, 'rows') as unknown[][];
  const col = (c: string) => {
    const i = cols.indexOf(c);
    if (i < 0) throw new Error(`${PG.file}: no column ${c}`);
    return i;
  };
  const HERO = 'Reserve a table at highly rated restaurant in Paris for 2.';
  const row = rows.find((r) => r[col('task')] === HERO);
  if (!row) throw new Error(`${PG.file}: the example task is missing`);
  const src = `\`${PG.file}\` → row "${HERO}"`;
  fact('hero-task', `“${HERO}” (${String(row[col('website')])})`, src);
  fact('hero-rc', String(row[col('rowcol')]), `${src}, column \`rowcol\``);
  fact('hero-nogoal', String(row[col('halfnod_tree_nogoal')]), `${src}, column \`halfnod_tree_nogoal\``);
  fact('hero-voice', String(row[col('halfnod_tree_saygoal_voice')]), `${src}, column \`halfnod_tree_saygoal_voice\``);

  // Iteration 1's worst suggested goal, for a task whose text is in the pack
  const LA_TASK = 'Find Italian restaurants in New York City near Central Park.';
  const la = rows.find((r) => r[col('task')] === LA_TASK);
  const v1tasks = raw(W1, 'tasks') as { taskId: string; pick?: { goal?: string; jaccard?: number } }[];
  const pick = la && v1tasks.find((t) => t.taskId === la[col('taskId')])?.pick;
  if (!pick?.goal || pick.jaccard === undefined) throw new Error(`${W1.file}: no suggested goal for the example task`);
  fact('la-task', `“${LA_TASK}”`, `\`${PG.file}\` → row "${LA_TASK}"`);
  fact('la-goal', `“${pick.goal}”`, `${ref(W1, 'tasks[taskId].pick.goal')} for that task`);
}

// Model calls in the benchmark
{
  const sources = ['goals', 'nogoal', 'pickgoal', 'saygoal', 'fullgoal'];
  const calls = [W, T].reduce((s, src) => s + sources.reduce((a, k) => a + num(src, `llm.${k}.calls`), 0), 0);
  fact('bench-calls-v2', String(calls), `sum of \`llm.*.calls\` in ${ref(W, 'llm')} and ${ref(T, 'llm')}`);
  fact('bench-list-usd-v2', usd(num(W, 'usd.total') + num(T, 'usd.total')), `${ref(W, 'usd.total')} + ${ref(T, 'usd.total')}`);
  const ms = [W, T].flatMap((src) => sources.filter((k) => k !== 'goals').map((k) => num(src, `llm.${k}.medianMs`)));
  fact('bench-median-s-v2', range(ms, secs), `\`llm.{nogoal,pickgoal,saygoal,fullgoal}.medianMs\` in both iteration 2 files`);
}
at('paid-v2', W, 'spend.iterationUsd', usd);

// ----- Iteration 1 (v1 files)

at('v1-full-x-web', W1, vs('halfnod_tree_fullgoal'), times);
at('v1-nogoal-x-web', W1, vs('halfnod_tree_nogoal'), times);
at('v1-prior-x-web', W1, vs('tree_prior'), times);
at('v1-nogoal-web', W1, task('halfnod_tree_nogoal'));
at('v1-pick-web', W1, task('halfnod_tree_pickgoal'));
at('v1-pick-jaccard-web', W1, 'pickgoal.meanJaccard', f2);
at('v1-pick-zero-web', W1, 'pickgoal.zeroJaccardTasks', f0);
at('v1-web-tasks', W1, 'counts.tasks', f0);
fact('v1-methods', String(Object.keys(raw(W1, 'methods') as object).length), `number of keys in ${ref(W1, 'methods')}`);
at('v1-click-rc-web', W1, 'methods.rowcol.perOp.CLICK.reachable.mean');
at('v1-click-full-web', W1, 'methods.halfnod_tree_fullgoal.perOp.CLICK.reachable.mean');
{
  const p1 = 'methods.rowcol.perOp.CLICK.reachable.mean';
  const p2 = 'methods.halfnod_tree_fullgoal.perOp.CLICK.reachable.mean';
  fact('v1-click-x-web', `${(num(W1, p1) / num(W1, p2)).toFixed(1)}×`, `${ref(W1, p1)} ÷ \`${p2}\``);
  const gaps: number[] = [];
  for (const src of [W1, T1]) {
    for (const g of ['nogoal', 'pickgoal', 'fullgoal']) gaps.push(num(src, task(`halfnod_deck_${g}`)) - num(src, task(`halfnod_tree_${g}`)));
  }
  if (gaps.some((g) => g <= 0)) throw new Error('iteration 1: the deck beat the tree somewhere; the deck sentence needs rewording');
  fact('v1-deck-gap', range(gaps, f1), `\`methods.halfnod_deck_*\` − \`methods.halfnod_tree_*\` (\`perTask.all.mean\`), three goal regimes, ${ref(W1, 'methods')} and ${ref(T1, 'methods')}`);
}
at('v1-macro-pct-web', W1, 'methods.halfnod_deck_fullgoal.deck.covered', pct);
at('v1-value-type-web', W1, 'methods.halfnod_deck_fullgoal.deck.typeValueCardHits', f0);
at('v1-value-select-web', W1, 'methods.halfnod_deck_fullgoal.deck.selectValueCardHits', f0);

// ----- Ranker fit

at('rk-goal-r1-default', RANKER, 'modes.goal.default["R@1"]', f3);
at('rk-goal-r1-fit', RANKER, 'modes.goal.fitted["R@1"]', f3);
at('rk-goal-r10-default', RANKER, 'modes.goal.default["R@10"]', f3);
at('rk-goal-r10-fit', RANKER, 'modes.goal.fitted["R@10"]', f3);
at('rk-nogoal-r1-default', RANKER, 'modes.nogoal.default["R@1"]', f3);
at('rk-nogoal-r1-fit', RANKER, 'modes.nogoal.fitted["R@1"]', f3);
at('rk-train-steps', RANKER, 'modes.goal.train_steps', f0);
at('rk-eval-steps', RANKER, 'modes.goal.fitted.steps_scored', f0);
fact('rk-features', String(Object.keys(raw(RANKER, 'modes.goal.weights') as object).length), `number of keys in ${ref(RANKER, 'modes.goal.weights')}`);

// ----- Model pilot

const PILOT_MODELS = Object.keys(raw(PILOT, 'models') as object);
fact('pilot-models', String(PILOT_MODELS.length), `number of keys in ${ref(PILOT, 'models')}`);
at('pilot-steps', PILOT, 'steps', f0);
at('pilot-feature-steps', PILOT, 'feature.mean_tree_steps', f3);
at('pilot-luna-steps', PILOT, 'models["openai-gpt-6-luna"].mean_tree_steps', f3);
at('pilot-gemini-steps', PILOT, 'models["gemini-3-5-flash-lite"].mean_tree_steps', f3);
{
  const p1 = 'models["gemini-3-5-flash-lite"].usd';
  const p2 = 'models["openai-gpt-6-luna"].usd';
  fact('pilot-gemini-cost-x', `${(num(PILOT, p1) / num(PILOT, p2)).toFixed(1)}×`, `${ref(PILOT, p1)} ÷ \`${p2}\``);
}
at('pilot-qwen-malformed', PILOT, 'models["qwen-4-35b-a3b"].statuses.malformed', f0);
at('pilot-mistral-s', PILOT, 'models["mistral-small-3-2-24b-instruct"].median_ms', secs);
{
  const m = /median_ms <= (\d+)/.exec(text(PILOT, 'rule'));
  if (!m) throw new Error(`${PILOT.file}: rule has no latency limit`);
  fact('pilot-max-s', secs(Number(m[1])), `${ref(PILOT, 'rule')} (median_ms limit)`);
}
fact('pilot-rule', `“${text(PILOT, 'rule')}”`, ref(PILOT, 'rule'));

// ----- Live sites, oracle presser

interface LiveRun {
  completed: boolean;
  steps: number;
  presses: number;
  seconds: number;
  actions: { name: string; steps: number; seconds: number; via: string }[];
  ai: { calls: number; ok: number; medianMs: number | null };
  valueCards: number;
}
interface LiveTask {
  id: string;
  site: string;
  gold: unknown[];
  runs: { rowcol: LiveRun; halfnod: LiveRun };
}
const liveTasks = raw(LIVE, 'tasks') as LiveTask[];
const both = liveTasks.filter((t) => t.runs.rowcol?.completed && t.runs.halfnod?.completed);
const liveSum = (mode: 'rowcol' | 'halfnod', k: 'steps' | 'presses' | 'seconds') => both.reduce((s, t) => s + t.runs[mode][k], 0);
const liveSrc = (what: string) => `sum of \`tasks[].runs.${what}\` in \`${LIVE.file}\` (tasks done in both modes)`;
fact('live-tasks', String(both.length), `tasks with both runs completed in \`${LIVE.file}\``);
fact('live-completion', `${both.length} of ${liveTasks.length} tasks completed in both modes`, `\`tasks[].runs.{rowcol,halfnod}.completed\` in \`${LIVE.file}\``);
fact('live-rc-steps', f0(liveSum('rowcol', 'steps')), liveSrc('rowcol.steps'));
fact('live-hn-steps', f0(liveSum('halfnod', 'steps')), liveSrc('halfnod.steps'));
fact('live-x', times(liveSum('rowcol', 'steps') / liveSum('halfnod', 'steps')), `${liveSrc('rowcol.steps')} ÷ the same for \`halfnod\``);
fact('live-rc-presses', f0(liveSum('rowcol', 'presses')), liveSrc('rowcol.presses'));
fact('live-hn-presses', f0(liveSum('halfnod', 'presses')), liveSrc('halfnod.presses'));
fact('live-rc-s', f0(liveSum('rowcol', 'seconds')), liveSrc('rowcol.seconds'));
fact('live-hn-s', f0(liveSum('halfnod', 'seconds')), liveSrc('halfnod.seconds'));
{
  const medians = liveTasks.map((t) => t.runs.halfnod?.ai.medianMs).filter((x): x is number => typeof x === 'number');
  fact('live-model-s', range(medians, secs), `\`tasks[].runs.halfnod.ai.medianMs\` in \`${LIVE.file}\``);
  const wiki = liveTasks.find((t) => t.id === 'wikipedia');
  const typing = wiki?.runs.rowcol.actions.find((a) => a.via === 'keyboard');
  if (!typing) throw new Error(`${LIVE.file}: no keyboard action in the Wikipedia row-column run`);
  const p = 'tasks[id=wikipedia].runs.rowcol.actions[via=keyboard]';
  fact('live-wiki-type-name', typing.name, `\`${LIVE.file}\` → \`${p}.name\``);
  fact('live-wiki-type-steps', f0(typing.steps), `\`${LIVE.file}\` → \`${p}.steps\``);
  fact('live-wiki-type-s', f1(typing.seconds), `\`${LIVE.file}\` → \`${p}.seconds\``);
}
fact('live-label', text(LIVE, 'label'), ref(LIVE, 'label'));

// ---------------------------------------------------------------------------
// Tables

tableBlock('ladder', () => {
  const rows = LADDER.map(({ id, label, does }) => [
    label,
    does,
    f1(num(W, task(id))),
    minutes(num(W, sec(id))),
    times(num(W, vs(id))),
    f1(num(T, task(id))),
    times(num(T, vs(id))),
  ]);
  return [
    table(
      ['Setup', 'What the person does', 'test_website: steps per task', 'Minutes at 1 s per step', 'vs row-column', 'test_task: steps per task', 'vs row-column'],
      ['l', 'l', 'r', 'r', 'r', 'r', 'r'],
      rows,
    ),
    '',
    `Source: \`${W.file}\` and \`${T.file}\` → \`methods.<id>.perTask.all.mean\`, \`.secondsPerTask["1.00"].mean\` and \`.vsRowcol.all.ratioOfMeans\` (ratio of means), for ${LADDER.map((l) => `\`${l.id}\``).join(', ')}. Mean over ${f0(num(W, 'counts.tasks'))} and ${f0(num(T, 'counts.tasks'))} tasks, every step counted, goal entry included.`,
  ].join('\n');
});

tableBlock('per-action', () => {
  const cols = [
    ['rowcol', 'Row-column'],
    ['halfnod_tree_nogoal', 'Halfnod, no goal'],
    ['halfnod_tree_saygoal_voice', 'Halfnod, spoken goal'],
    ['halfnod_tree_fullgoal', 'Halfnod, whole sentence (upper bound)'],
  ] as const;
  const what = { CLICK: 'Click a link or button', TYPE: 'Type a value (reach the field, then type)', SELECT: 'Choose from a list (reach it, then choose)' };
  const rows = (['CLICK', 'TYPE', 'SELECT'] as const).map((op) => [
    `${what[op]} (n = ${f0(num(W, `methods.rowcol.perOp.${op}.reachable.n`))})`,
    ...cols.map(([id]) => f1(num(W, `methods.${id}.perOp.${op}.reachable.mean`))),
  ]);
  return [
    table(['Action, test_website', ...cols.map(([, l]) => l)], ['l', 'r', 'r', 'r', 'r'], rows),
    '',
    `Mean steps per action over reachable steps. Source: \`${W.file}\` → \`methods.<id>.perOp.<op>.reachable.mean\`.`,
  ].join('\n');
});

tableBlock('noisy', () => {
  const ids = [
    ['rowcol', 'Row-column'],
    ['halfnod_tree_nogoal', 'Halfnod, no goal'],
    ['halfnod_tree_saygoal_voice', 'Halfnod, spoken goal'],
    ['halfnod_tree_fullgoal', 'Halfnod, whole sentence (upper bound)'],
  ] as const;
  const rows = ids.map(([id, label]) => [
    label,
    f1(num(W, task(id))),
    f1(num(W, `methods.${id}.noisyPerTask.e005.mean`)),
    f1(num(W, `methods.${id}.noisyPerTask.e015.mean`)),
  ]);
  const share = (path: string) => `${f0(num(W, path) * 100)}% of presses mistimed`;
  return [
    table(['test_website, steps per task', 'Perfect presser', share('config.noise.low.e'), share('config.noise.default.e')], ['l', 'r', 'r', 'r'], rows),
    '',
    `Expected steps per task when each press is mistimed with that probability and each mistake costs an undo of ${f0(num(W, 'config.noise.default.undo'))} steps plus a retry. Source: \`${W.file}\` → \`methods.<id>.noisyPerTask.{e005,e015}.mean\`, \`config.noise\`. For scale: when six people with cerebral palsy picked letters with one switch, timing errors averaged 15.3% and 14.0% in the two conditions, and the scan periods they chose for themselves averaged 1.55 s (range 1.2–2.25 s), so real times run longer than 1 s per step suggests ([Simpson, Koester & LoPresti (2006)](https://kpronline.com/files/Evaluation-of-an-adaptive-row-column-scanning-system.pdf), *Technology and Disability* 18, 127–138, Table 7).`,
  ].join('\n');
});

tableBlock('live-bench', () => {
  const rows = liveTasks.map((t) => [
    t.id,
    t.site,
    String(t.gold.length),
    t.runs.rowcol.completed ? String(t.runs.rowcol.steps) : 'not done',
    t.runs.halfnod.completed ? String(t.runs.halfnod.steps) : 'not done',
    String(t.runs.rowcol.presses),
    String(t.runs.halfnod.presses),
    f1(t.runs.rowcol.seconds),
    f1(t.runs.halfnod.seconds),
    t.runs.halfnod.ai.medianMs === null ? '–' : secs(t.runs.halfnod.ai.medianMs),
  ]);
  rows.push([
    `**Total (${both.length} tasks done in both modes)**`,
    '',
    '',
    `**${f0(liveSum('rowcol', 'steps'))}**`,
    `**${f0(liveSum('halfnod', 'steps'))}**`,
    `**${f0(liveSum('rowcol', 'presses'))}**`,
    `**${f0(liveSum('halfnod', 'presses'))}**`,
    `**${f0(liveSum('rowcol', 'seconds'))}**`,
    `**${f0(liveSum('halfnod', 'seconds'))}**`,
    '',
  ]);
  return [
    table(
      ['Task', 'Site', 'Actions', 'Row-column steps', 'Halfnod steps', 'Row-column presses', 'Halfnod presses', 'Row-column s', 'Halfnod s', 'Model answer, median s'],
      ['l', 'l', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'],
      rows,
    ),
    '',
    `Source: \`${LIVE.file}\` (${text(LIVE, 'label')}) → \`tasks[].runs.{rowcol,halfnod}.{steps,presses,seconds}\`, \`runs.halfnod.ai.medianMs\`. One run per mode.`,
  ].join('\n');
});

tableBlock('pilot', () => {
  type M = { R1: number; R3: number; steps: number; ok: number; ms: number; usd: number };
  const m = (k: string): M => ({
    R1: num(PILOT, `models["${k}"]["R@1"]`),
    R3: num(PILOT, `models["${k}"]["R@3"]`),
    steps: num(PILOT, `models["${k}"].mean_tree_steps`),
    ok: num(PILOT, `models["${k}"].parse_ok_rate`),
    ms: num(PILOT, `models["${k}"].median_ms`),
    usd: num(PILOT, `models["${k}"].usd`),
  });
  const rows = PILOT_MODELS.map((k) => {
    const x = m(k);
    return [`\`${k}\`${k === text(PILOT, 'recommended') ? ' (chosen)' : ''}`, f3(x.R1), f3(x.R3), f3(x.steps), pct(x.ok), secs(x.ms), `$${x.usd.toFixed(4)}`];
  });
  rows.push(['Feature ranker alone (no model)', f3(num(PILOT, 'feature["R@1"]')), f3(num(PILOT, 'feature["R@3"]')), f3(num(PILOT, 'feature.mean_tree_steps')), '–', '–', '–']);
  return [
    table(['Model', 'R@1', 'R@3', 'Mean scan-tree steps', 'Answers parsed', 'Median latency, s', `Cost for ${f0(num(PILOT, 'steps'))} steps`], ['l', 'r', 'r', 'r', 'r', 'r', 'r'], rows),
    '',
    `${f0(num(PILOT, 'steps'))} ${text(PILOT, 'split')} steps with the full goal, same steps for every model. Rule: ${text(PILOT, 'rule')}. Source: \`${PILOT.file}\`.`,
  ].join('\n');
});

tableBlock('pilot-command', () =>
  [
    '```sh',
    `pnpm -F bench pilot --split ${text(PILOT, 'split')} --steps ${f0(num(PILOT, 'steps'))} --models ${PILOT_MODELS.join(',')} --max-usd ${f2(num(PILOT, 'spend.cap_usd'))}`,
    '```',
  ].join('\n'),
);

// ----- Field sessions (session-log exports and phone latency files), when present

interface SessionTask {
  task: string;
  mode: string | null;
  goalSource: string | null;
  presses: number;
  steps: number;
  durationMs: number | null;
  completed: boolean;
}
interface SessionDoc {
  format: string;
  tasks: SessionTask[];
  events: { kind: string; host?: string; task?: string }[];
}
interface LatencyDoc {
  kind: string;
  recordedAt: string;
  summary: { n: number; lagMs: { median: number | null; p90: number | null }; rttMs: { median: number | null }; reactionMs: { median: number | null } };
}

function fieldFiles(): { name: string; json: unknown }[] {
  const dir = join(ROOT, SESSIONS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((name) => ({ name, json: JSON.parse(readFileSync(join(dir, name), 'utf8')) as unknown }));
}

const FIELD = fieldFiles();
const sessions = FIELD.filter((f) => (f.json as SessionDoc).format?.startsWith('halfnod-session/'));
const latencies = FIELD.filter((f) => (f.json as LatencyDoc).kind === 'halfnod-phone-latency');

{
  const runs = sessions.flatMap(({ json }) => (json as SessionDoc).tasks.filter((t) => t.durationMs !== null && (t.mode === 'halfnod' || t.mode === 'rowcol')));
  const done = runs.filter((t) => t.completed).length;
  fact(
    'field-sessions-status',
    runs.length === 0 ? PENDING : `${runs.length} runs in ${sessions.length} session file(s), ${done} completed; table in the README`,
    sessions.length === 0 ? `no session files in \`${SESSIONS_DIR}/\`` : `\`tasks[]\` of ${sessions.map((s) => `\`${SESSIONS_DIR}/${s.name}\``).join(', ')}`,
  );
  const lat = latencies.map(({ json }) => json as LatencyDoc).filter((d) => d.summary.n > 0);
  fact(
    'phone-latency-status',
    lat.length === 0
      ? PENDING
      : lat.map((d) => `median lag ${d.summary.lagMs.median === null ? '–' : f0(d.summary.lagMs.median)} ms, 90th percentile ${d.summary.lagMs.p90 === null ? '–' : f0(d.summary.lagMs.p90)} ms over ${d.summary.n} presses`).join('; '),
    latencies.length === 0 ? `no phone latency files in \`${SESSIONS_DIR}/\`` : `\`summary.lagMs\` of ${latencies.map((s) => `\`${SESSIONS_DIR}/${s.name}\``).join(', ')}`,
  );
}

tableBlock('field-sessions', () => {
  if (sessions.length === 0) return PENDING;
  type Run = SessionTask & { host: string; file: string };
  const runs: Run[] = [];
  for (const { name, json } of sessions) {
    const doc = json as SessionDoc;
    for (const t of doc.tasks) {
      if (t.durationMs === null || (t.mode !== 'halfnod' && t.mode !== 'rowcol')) continue;
      const start = doc.events.find((e) => e.task === t.task && e.kind === 'task-start');
      runs.push({ ...t, host: start?.host ?? 'unknown', file: name });
    }
  }
  if (runs.length === 0) return PENDING;
  const hosts = [...new Set(runs.map((r) => r.host))];
  const last = (host: string, mode: string) => runs.filter((r) => r.host === host && r.mode === mode).at(-1);
  const cell = (r: Run | undefined) => (r ? [r.completed ? 'yes' : 'gave up', String(r.steps), String(r.presses), f1((r.durationMs ?? 0) / 1000)] : ['–', '–', '–', '–']);
  const rows = hosts.map((h) => [h, ...cell(last(h, 'rowcol')), ...cell(last(h, 'halfnod')), last(h, 'halfnod')?.goalSource ?? '–']);
  const done = hosts.filter((h) => last(h, 'rowcol')?.completed && last(h, 'halfnod')?.completed);
  const sum = (mode: string, f: (r: Run) => number) => done.reduce((s, h) => s + f(last(h, mode)!), 0);
  rows.push([
    `**Total (${done.length} site${done.length === 1 ? '' : 's'} done in both modes)**`,
    '',
    `**${sum('rowcol', (r) => r.steps)}**`,
    `**${sum('rowcol', (r) => r.presses)}**`,
    `**${f0(sum('rowcol', (r) => (r.durationMs ?? 0) / 1000))}**`,
    '',
    `**${sum('halfnod', (r) => r.steps)}**`,
    `**${sum('halfnod', (r) => r.presses)}**`,
    `**${f0(sum('halfnod', (r) => (r.durationMs ?? 0) / 1000))}**`,
    '',
  ]);
  return [
    table(
      ['Site', 'Row-column done', 'Steps', 'Presses', 'Seconds', 'Halfnod done', 'Steps', 'Presses', 'Seconds', 'Goal from'],
      ['l', 'l', 'r', 'r', 'r', 'l', 'r', 'r', 'r', 'l'],
      rows,
    ),
    '',
    `One participant (the builder, not a switch user), phone as the only switch, last run per site and mode. Source: \`${SESSIONS_DIR}/\` → ${sessions.map((s) => `\`${s.name}\``).join(', ')} (\`tasks[]\`, host from each task's \`task-start\` event).`,
  ].join('\n');
});

tableBlock('phone-latency', () => {
  if (latencies.length === 0) return PENDING;
  const rows = latencies.map(({ name, json }) => {
    const d = json as LatencyDoc;
    const ms = (x: number | null) => (x === null ? '–' : f0(x));
    return [`\`${name}\``, String(d.summary.n), ms(d.summary.lagMs.median), ms(d.summary.lagMs.p90), ms(d.summary.rttMs.median), ms(d.summary.reactionMs.median)];
  });
  return [
    table(['File', 'Presses', 'Lag median, ms', 'Lag p90, ms', 'Round trip median, ms', 'Reaction median, ms'], ['l', 'r', 'r', 'r', 'r', 'r'], rows),
    '',
    `Lag = arrival on the computer − press time on the phone, moved onto the computer's clock. Source: \`${SESSIONS_DIR}/\` → \`summary\` of each phone latency file.`,
  ].join('\n');
});

// Filled in after the docs are read: every inline fact the docs use, with its source.
tableBlock('sources', () => {
  const used = [...usedNames].filter((n) => facts.has(n)).sort();
  return table(
    ['Block', 'Value', 'Read from'],
    ['l', 'l', 'l'],
    used.map((n) => [`\`${n}\``, facts.get(n)!.value.replace(/\|/g, '\\|'), facts.get(n)!.source.replace(/\|/g, '\\|')]),
  );
});

// ---------------------------------------------------------------------------
// Rewriting the docs

const OPEN = /<!-- numbers:([a-z0-9-]+) -->/g;
const CLOSE = /<!-- \/numbers:([a-z0-9-]+) -->/g;
const BLOCK = /<!-- numbers:([a-z0-9-]+) -->([\s\S]*?)<!-- \/numbers:\1 -->/g;
const usedNames = new Set<string>();

function renderBlock(name: string): string {
  const f = facts.get(name);
  if (f) return f.value;
  const t = tables.get(name);
  if (t) return `\n${t()}\n`;
  throw new Error(`unknown block ${name}`);
}

function checkMarkers(file: string, doc: string): void {
  const opens = [...doc.matchAll(OPEN)].map((m) => m[1]);
  const closes = [...doc.matchAll(CLOSE)].map((m) => m[1]);
  const blocks = [...doc.matchAll(BLOCK)].map((m) => m[1]);
  if (opens.length !== closes.length || opens.length !== blocks.length) {
    throw new Error(`${file}: unbalanced numbers markers (${opens.length} open, ${closes.length} close, ${blocks.length} matched)`);
  }
  for (const n of blocks) {
    if (!facts.has(n) && !tables.has(n)) throw new Error(`${file}: unknown block ${n}`);
    usedNames.add(n);
  }
}

if (process.argv.includes('--list')) {
  for (const [name, f] of facts) console.log(`${name} = ${f.value}    (${f.source})`);
  for (const name of tables.keys()) console.log(`${name} = [table]`);
  process.exit(0);
}

const check = process.argv.includes('--check');
const docs =DOCS.filter((f) => existsSync(join(ROOT, f))).map((file) => ({ file, before: readFileSync(join(ROOT, file), 'utf8') }));
for (const { file, before } of docs) checkMarkers(file, before);

let stale = 0;
for (const { file, before } of docs) {
  const after = before.replace(BLOCK, (_m, name: string) => `<!-- numbers:${name} -->${renderBlock(name)}<!-- /numbers:${name} -->`);
  if (after === before) continue;
  if (check) {
    const old = new Map([...before.matchAll(BLOCK)].map((m) => [m[1], m[2]]));
    const changed = [...after.matchAll(BLOCK)].filter((m) => old.get(m[1]) !== m[2]).map((m) => m[1]);
    console.error(`${file}: out of date with the result files (${[...new Set(changed)].join(', ')})`);
    stale++;
  } else {
    writeFileSync(join(ROOT, file), after);
    console.log(`${file}: updated`);
  }
}

if (!syncSiteData(check)) stale++;

const missing = DOCS.filter((f) => !existsSync(join(ROOT, f)));
if (missing.length) console.warn(`not found, skipped: ${missing.join(', ')}`);
if (check) {
  if (stale) {
    console.error(`${stale} file(s) out of date: run pnpm run docs`);
    process.exit(1);
  }
  console.log(`docs and site numbers match the result files (${usedNames.size} blocks in ${docs.length} docs)`);
}
