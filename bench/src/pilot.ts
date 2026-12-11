import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  GOAL_WEIGHTS,
  NOGOAL_WEIGHTS,
  buildPrompt,
  candidateStep,
  featureProbs,
  llmCandidates,
  llmRank,
  optimalTree,
  readingOrder,
  treeCost,
  type El,
  type LlmStatus,
  type Op,
  type Step,
  type Transport,
} from '@halfnod/engine';
import { BENCH_DIR, arg, loadSteps, targetIndices } from './data';
import { Budget, BudgetExceeded, MODELS, apiKeyFromEnv, modelInfo, veniceBalance, veniceTransport } from './venice';

// Small paid comparison of LLM rankers on a fixed sample of steps:
// pnpm -F bench pilot --split test_task --steps 40 --models a,b,c --max-usd 0.60

const MAX_TOKENS = 800;
const LATENCY_LIMIT_MS = 2500;
const EXPECTED_OUTPUT_TOKENS = 250;

const split = arg('split', 'test_task')!;
const nSteps = Number(arg('steps', '40'));
const models = arg('models', Object.keys(MODELS).join(','))!.split(',').filter(Boolean);
const k = Number(arg('k', '60'));
const seed = Number(arg('seed', '20261211'));
const maxUsd = Number(arg('max-usd', '0.60'));
const nogoalArg = arg('nogoal-model', 'auto')!;
const outPath = resolve(arg('out', resolve(BENCH_DIR, 'results', 'pilot.json'))!);
for (const m of models) modelInfo(m);

function mulberry32(s: number): () => number {
  let a = s >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(xs: T[], rnd: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** At most one step per task, op quotas of roughly 70/20/10 CLICK/TYPE/SELECT. */
function pickSteps(steps: Step[], n: number, rnd: () => number): Step[] {
  const quota: Record<Op, number> = { SELECT: Math.round(n * 0.1), TYPE: Math.round(n * 0.2), CLICK: 0 };
  quota.CLICK = n - quota.SELECT - quota.TYPE;
  const byTask = new Map<string, Step[]>();
  for (const s of steps) {
    if (targetIndices(s).length === 0) continue;
    const list = byTask.get(s.taskId) ?? [];
    list.push(s);
    byTask.set(s.taskId, list);
  }
  const tasks = shuffle([...byTask.keys()], rnd);
  const used = new Set<string>();
  const out: Step[] = [];
  for (const op of ['SELECT', 'TYPE', 'CLICK'] as const) {
    for (const t of tasks) {
      if (quota[op] === 0) break;
      if (used.has(t)) continue;
      const options = byTask.get(t)!.filter((s) => s.op === op);
      if (options.length === 0) continue;
      out.push(options[Math.floor(rnd() * options.length)]);
      used.add(t);
      quota[op]--;
    }
  }
  const order = new Map(tasks.map((t, i) => [t, i]));
  return out.sort((a, b) => order.get(a.taskId)! - order.get(b.taskId)! || a.step - b.step);
}

interface Score {
  rank: number;
  treeSteps: number;
}

function score(step: Step, probs: number[]): Score {
  const targets = targetIndices(step);
  const best = Math.max(...targets.map((i) => probs[i]));
  const isTarget = new Set(targets);
  let rank = 1;
  probs.forEach((p, j) => {
    if (!isTarget.has(j) && p >= best) rank++;
  });
  const ordered = readingOrder(step.els);
  const pos = new Map<El, number>(step.els.map((el, i) => [el, i]));
  const { root } = optimalTree(ordered.map((el) => probs[pos.get(el)!]));
  const treeSteps = Math.min(
    ...ordered.flatMap((el, i) => (isTarget.has(pos.get(el)!) ? [treeCost(root, i).steps] : [])),
  );
  return { rank, treeSteps };
}

interface Call {
  probs: number[];
  status: LlmStatus;
  ms: number;
  usd: number;
  cached: boolean;
}

const quantile = (xs: number[], q: number): number | null => {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (pos - lo);
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r4 = (x: number | null) => (x === null ? null : Math.round(x * 1e4) / 1e4);

function summary(scores: Score[], calls?: Call[]) {
  const out: Record<string, unknown> = {
    steps: scores.length,
    'R@1': r4(mean(scores.map((s) => (s.rank <= 1 ? 1 : 0)))),
    'R@3': r4(mean(scores.map((s) => (s.rank <= 3 ? 1 : 0)))),
    mean_tree_steps: r4(mean(scores.map((s) => s.treeSteps))),
  };
  if (calls) {
    const answered = calls.filter((c) => c.status === 'ok' || c.status === 'malformed');
    const statuses: Partial<Record<LlmStatus, number>> = {};
    for (const c of calls) statuses[c.status] = (statuses[c.status] ?? 0) + 1;
    Object.assign(out, {
      parse_ok_rate: r4(mean(calls.map((c) => (c.status === 'ok' ? 1 : 0)))),
      statuses,
      median_ms: r4(quantile(answered.map((c) => c.ms), 0.5)),
      p90_ms: r4(quantile(answered.map((c) => c.ms), 0.9)),
      usd: r4(calls.reduce((a, c) => a + c.usd, 0)),
      cached_calls: calls.filter((c) => c.cached).length,
    });
  }
  return out;
}

const apiKey = apiKeyFromEnv();
const budget = new Budget(maxUsd);
let stopped: string | null = null;

function guarded(t: Transport): Transport {
  return async (req) => {
    try {
      return await t(req);
    } catch (e) {
      if (e instanceof BudgetExceeded) stopped = e.message;
      throw e;
    }
  };
}

async function runModel(model: string, steps: Step[], bases: number[][], goals: (string | null)[]): Promise<Call[]> {
  const calls: Call[] = [];
  const cachedFlags: boolean[] = [];
  const t = guarded(
    veniceTransport({ model, apiKey, budget, maxTokens: MAX_TOKENS, onCall: (info) => cachedFlags.push(info.cached) }),
  );
  for (let i = 0; i < steps.length; i++) {
    if (stopped) break;
    const before = cachedFlags.length;
    const out = await llmRank(goals[i], steps[i], bases[i], t, k);
    calls.push({ probs: out.probs, status: out.llm.status, ms: out.ms, usd: out.usd, cached: cachedFlags.length > before && cachedFlags[before] });
  }
  return calls;
}

function estimateUsd(model: string, steps: Step[], bases: number[][], goals: (string | null)[]): number {
  const { in: pin, out: pout } = modelInfo(model);
  return steps.reduce((sum, s, i) => {
    const req = buildPrompt(goals[i], s.prev, llmCandidates(s, bases[i], k));
    const tokens = (req.system.length + req.user.length) / 3.5;
    return sum + (tokens * pin + EXPECTED_OUTPUT_TOKENS * pout) / 1e6;
  }, 0);
}

const balanceBefore = await veniceBalance(apiKey);
console.log(`balance before: ${balanceBefore}`);

const all = (await loadSteps(split)).map(candidateStep);
const chosen = pickSteps(all, nSteps, mulberry32(seed));
const mix: Record<string, number> = {};
for (const s of chosen) mix[s.op] = (mix[s.op] ?? 0) + 1;
console.log(`${chosen.length} steps from ${split}: ${JSON.stringify(mix)}`);

const goals = chosen.map((s) => s.task);
const nulls = chosen.map(() => null);
const goalBase = chosen.map((s) => featureProbs(s, s.task, GOAL_WEIGHTS));
const nogoalBase = chosen.map((s) => featureProbs(s, null, NOGOAL_WEIGHTS));

const nogoalPlanned = nogoalArg === 'none' ? null : nogoalArg === 'auto' ? models : [nogoalArg];
const estimate =
  models.reduce((a, m) => a + estimateUsd(m, chosen, goalBase, goals), 0) +
  (nogoalPlanned ? Math.max(...nogoalPlanned.map((m) => estimateUsd(m, chosen, nogoalBase, nulls))) : 0);
console.log(`estimated spend: ${estimate.toFixed(4)} USD (cap ${maxUsd})`);
if (estimate > maxUsd) {
  console.error('estimated spend is over the cap; use fewer steps or models');
  process.exit(1);
}

const goalCalls = Object.fromEntries(
  await Promise.all(models.map(async (m) => [m, await runModel(m, chosen, goalBase, goals)] as const)),
);

const featureScores = chosen.map((s, i) => score(s, goalBase[i]));
const modelSummaries: Record<string, Record<string, unknown>> = {};
const modelScores: Record<string, Score[]> = {};
for (const m of models) {
  const calls = goalCalls[m];
  modelScores[m] = calls.map((c, i) => score(chosen[i], c.probs));
  modelSummaries[m] = summary(modelScores[m], calls);
}

const eligible = models.filter(
  (m) => goalCalls[m].length === chosen.length && ((modelSummaries[m].median_ms as number | null) ?? Infinity) <= LATENCY_LIMIT_MS,
);
const recommended =
  [...eligible].sort(
    (a, b) =>
      (modelSummaries[a].mean_tree_steps as number) - (modelSummaries[b].mean_tree_steps as number) ||
      (modelSummaries[a].usd as number) - (modelSummaries[b].usd as number),
  )[0] ?? null;

let nogoal: Record<string, unknown> | null = null;
const nogoalModel = nogoalArg === 'none' ? null : nogoalArg === 'auto' ? recommended : nogoalArg;
if (nogoalModel && !stopped) {
  const calls = await runModel(nogoalModel, chosen, nogoalBase, nulls);
  nogoal = {
    model: nogoalModel,
    feature: summary(chosen.map((s, i) => score(s, nogoalBase[i]))),
    llm: summary(
      calls.map((c, i) => score(chosen[i], c.probs)),
      calls,
    ),
  };
}

const balanceAfter = await veniceBalance(apiKey);
const result = {
  split,
  seed,
  k,
  max_tokens: MAX_TOKENS,
  steps: chosen.length,
  mix,
  rule: `recommended = lowest mean_tree_steps among models with median_ms <= ${LATENCY_LIMIT_MS}`,
  recommended,
  feature: summary(featureScores),
  models: modelSummaries,
  nogoal,
  spend: {
    cap_usd: maxUsd,
    estimate_usd: r4(estimate),
    tracked_usd: r4(budget.spent),
    unaccounted_usd: r4(budget.unaccounted),
    fresh_calls: budget.calls,
    balance_before_usd: balanceBefore,
    balance_after_usd: balanceAfter,
    stopped,
  },
  rows: chosen.map((s, i) => ({
    taskId: s.taskId,
    step: s.step,
    op: s.op,
    n: s.els.length,
    feature: featureScores[i],
    models: Object.fromEntries(
      models.map((m) => [m, goalCalls[m][i] ? { ...modelScores[m][i], status: goalCalls[m][i].status, ms: Math.round(goalCalls[m][i].ms) } : null]),
    ),
  })),
};

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(result, null, 2)}\n`);

const pad = (s: unknown, w: number) => String(s ?? '-').padEnd(w);
console.log(`\n${pad('ranker', 32)}${pad('parse', 7)}${pad('R@1', 7)}${pad('R@3', 7)}${pad('steps', 8)}${pad('med ms', 8)}${pad('p90 ms', 8)}usd`);
const line = (name: string, s: Record<string, unknown>) =>
  console.log(
    `${pad(name, 32)}${pad(s.parse_ok_rate, 7)}${pad(s['R@1'], 7)}${pad(s['R@3'], 7)}${pad(s.mean_tree_steps, 8)}${pad(s.median_ms === undefined ? undefined : Math.round(s.median_ms as number), 8)}${pad(s.p90_ms === undefined ? undefined : Math.round(s.p90_ms as number), 8)}${s.usd ?? '-'}`,
  );
line('feature (goal)', result.feature);
for (const m of models) line(m, modelSummaries[m]);
if (nogoal) {
  line('feature (no goal)', nogoal.feature as Record<string, unknown>);
  line(`${nogoal.model} (no goal)`, nogoal.llm as Record<string, unknown>);
}
console.log(`\nrecommended: ${recommended}`);
console.log(`tracked spend ${budget.spent.toFixed(4)} USD (+${budget.unaccounted.toFixed(4)} unaccounted); balance ${balanceBefore} -> ${balanceAfter}`);
if (stopped) console.log(`stopped early: ${stopped}`);
console.log(`wrote ${outPath}`);
