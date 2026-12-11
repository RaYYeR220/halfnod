import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { gunzipSync } from 'node:zlib';
import {
  BLEND_WITHOUT_GOAL,
  BLEND_WITH_GOAL,
  DEFAULT_NOISE,
  LLM_TOP_K,
  type El,
  type LlmRequest,
  type Transport,
} from '@halfnod/engine';
import { INTERVALS_S, r4, summarize } from './aggregate';
import { BENCH_DIR, DATA_DIR, arg, loadSteps } from './data';
import { METHODS, REGIMES, evaluateSplit, type Prediction, type SplitEvaluation } from './harness';
import { DECK_K, GATE_TAUS, MACRO_MAX_ACTIONS, MAX_LLM_CHIPS, NOISE_LOW, VALUE_RULES, type BenchStep, type Card, type ValueRule } from './methods';
import { COMPLETION_K, STOPWORDS, VOICE_GOAL, buildVocab } from './saygoal';
import { workerTrees } from './trees';
import { Budget, BudgetExceeded, CACHE_DIR, VeniceError, apiKeyFromEnv, modelInfo, requestBody, veniceBalance, veniceTransport } from './venice';

// Benchmark run over one split (second iteration; the first one's results stay in bench/results/*.json):
// pnpm -F bench run run --split test_task [--model openai-gpt-6-luna] [--max-usd 1.50] [--concurrency 6] [--tasks N --out file]
// pnpm -F bench run run --split test_website [--tau x]
// test_task tunes the gated deck's tau; other splits take it from results/v2/test_task.json (or --tau).
// The cap covers every paid call made by this script in one iteration (--iteration, ledger in bench/.llm-cache).

const MAX_TOKENS = 800;
const TIMEOUT_MS = 30_000;
const EXPECTED_RANK_OUT = 250;
const EXPECTED_GOAL_OUT = 120;
const TOP_PROBS = 40;
// Billing has run about 18% above the price table in venice.ts, so cap checks scale tracked cost by this.
const PRICE_MARGIN = 1.25;

const split = arg('split');
if (!split) {
  console.error('usage: tsx src/run.ts --split <test_task|test_website> [--model m] [--max-usd 2.50] [--concurrency 6]');
  process.exit(2);
}
const model = arg('model', 'openai-gpt-6-luna')!;
const iteration = arg('iteration', 'v2')!;
const maxUsd = Number(arg('max-usd', '1.50'));
const concurrency = Number(arg('concurrency', '6'));
const taskLimit = arg('tasks') ? Number(arg('tasks')) : null;
const threads = Number(arg('threads', '6'));
const resultsDir = resolve(BENCH_DIR, 'results', 'v2');
const outPath = resolve(arg('out', resolve(resultsDir, `${split}.json`))!);
const playgroundDir = resolve(arg('playground', resolve(BENCH_DIR, '..', 'apps', 'web', 'public', 'playground'))!);
modelInfo(model);

const ledgerPath = resolve(CACHE_DIR, 'ledger.json');
interface Ledger {
  spentUsd: number;
  runs: {
    at: string;
    split: string;
    model: string;
    usd: number;
    balanceBeforeUsd?: number | null;
    balanceAfterUsd?: number | null;
    note?: string;
    /** Benchmark iteration; runs without one belong to v1. */
    iteration?: string;
  }[];
}
const ledger: Ledger = existsSync(ledgerPath) ? JSON.parse(readFileSync(ledgerPath, 'utf8')) : { spentUsd: 0, runs: [] };
const inIteration = (r: Ledger['runs'][number]) => (r.iteration ?? 'v1') === iteration;
const spentBefore = ledger.runs.filter(inIteration).reduce((a, r) => a + r.usd, 0);
const remaining = maxUsd - spentBefore;
console.log(
  `iteration ${iteration}: cap ${maxUsd} USD, spent by its earlier runs ${spentBefore.toFixed(4)}, remaining ${remaining.toFixed(4)} ` +
    `(all iterations ${ledger.spentUsd.toFixed(4)})`,
);

// Typing vocabulary for short goals: words of every train task text, most frequent first.
const vocabPath = resolve(DATA_DIR, 'train_task_texts.json');
if (!existsSync(vocabPath)) {
  console.error(`missing ${vocabPath}; run: python -I bench/py/train_vocab.py`);
  process.exit(2);
}
const vocabFile = JSON.parse(readFileSync(vocabPath, 'utf8')) as {
  dataset: string;
  revision: string;
  split: string;
  tasks: number;
  excluded: Record<string, number>;
  texts: string[];
};
if (vocabFile.split !== 'train') throw new Error(`${vocabPath} is not from the train split`);
const vocab = buildVocab(vocabFile.texts);

// Gated deck tau (per value-card rule): tuned on test_task, then frozen for every other split.
// --tau x sets it for both rules, --tau-ablation y for the 'tau' rule alone.
const tauArg = arg('tau');
let tau: Record<ValueRule, number> | undefined =
  tauArg === undefined ? undefined : { always: Number(tauArg), tau: Number(arg('tau-ablation', tauArg)) };
let tauSource = tauArg === undefined ? 'tuned on this split (full goal)' : '--tau';
if (tau === undefined && split !== 'test_task') {
  const tuned = resolve(resultsDir, 'test_task.json');
  if (!existsSync(tuned)) {
    console.error(`no tau: run test_task first (it writes ${tuned}) or pass --tau`);
    process.exit(2);
  }
  const t = JSON.parse(readFileSync(tuned, 'utf8')) as { gate?: { tau: Record<ValueRule, number>; tuned: boolean } };
  if (!t.gate?.tuned) throw new Error(`${tuned} has no tuned tau`);
  tau = t.gate.tau;
  tauSource = 'frozen from results/v2/test_task.json';
}
if (tau !== undefined && !Object.values(tau).every(Number.isFinite)) throw new Error('bad --tau');
console.log(`vocabulary ${vocab.length} words from ${vocabFile.tasks} train tasks; tau ${tau ? JSON.stringify(tau) : 'tuned here'} (${tauSource})`);

const apiKey = apiKeyFromEnv();
const balanceBefore = await veniceBalance(apiKey);
console.log(`balance before: ${balanceBefore}`);

let steps = (await loadSteps(split)) as BenchStep[];
if (taskLimit !== null) {
  const keep = new Set([...new Set(steps.map((s) => s.taskId))].slice(0, taskLimit));
  steps = steps.filter((s) => keep.has(s.taskId));
}
const mindact = JSON.parse(gunzipSync(readFileSync(resolve(DATA_DIR, 'mindact_scores.json.gz'))).toString('utf8')) as Record<
  string,
  Record<string, number>
>;

interface PlaygroundIndex {
  tasks: { taskId: string }[];
}
const indexPath = resolve(playgroundDir, 'index.json');
const playgroundIds = existsSync(indexPath)
  ? (JSON.parse(readFileSync(indexPath, 'utf8')) as PlaygroundIndex).tasks.map((t) => t.taskId)
  : [];
const inSplit = new Set(steps.map((s) => s.taskId));
const playground = new Set(playgroundIds.filter((id) => inSplit.has(id)));

// Budget: tracked from response usage; a worst-case slack per concurrent call keeps the cap hard.
const slack = concurrency * ((4000 * modelInfo(model).in + MAX_TOKENS * modelInfo(model).out) / 1e6);
const budget = new Budget(Math.max(0, (remaining - slack) / PRICE_MARGIN));
let fresh = 0;
let cached = 0;
let stopped: string | null = null;
let errorsLogged = 0;
const base = veniceTransport({
  model,
  apiKey,
  budget,
  maxTokens: MAX_TOKENS,
  timeoutMs: TIMEOUT_MS,
  onCall: (info) => (info.cached ? cached++ : fresh++),
});
// Requests the provider rejects outright (HTTP 400, e.g. a page flagged by its content filter) are remembered,
// so reruns get the same failure without sending them again.
const rejectedDir = resolve(CACHE_DIR, model, 'rejected');
const requestKey = (req: LlmRequest) => createHash('sha256').update(JSON.stringify(requestBody(model, req, MAX_TOKENS))).digest('hex');
let rejected = 0;
// Identical requests in one run share one reply, so the run agrees with what the cache keeps.
const inFlight = new Map<string, ReturnType<Transport>>();
const transport: Transport = (req) => {
  const k = requestKey(req);
  const pending = inFlight.get(k);
  if (pending) return pending;
  const p = send(req);
  inFlight.set(k, p);
  return p;
};
const send: Transport = async (req) => {
  const rejectedFile = resolve(rejectedDir, `${requestKey(req)}.json`);
  if (existsSync(rejectedFile)) {
    rejected++;
    const r = JSON.parse(readFileSync(rejectedFile, 'utf8')) as { status: number; message: string };
    throw new VeniceError(r.status, r.message);
  }
  for (let attempt = 0; ; attempt++) {
    if (stopped) throw new BudgetExceeded(stopped);
    try {
      return await base(req);
    } catch (e) {
      if (e instanceof BudgetExceeded) {
        stopped ??= e.message;
        throw e;
      }
      if (e instanceof VeniceError && e.status === 400) {
        rejected++;
        mkdirSync(rejectedDir, { recursive: true });
        writeFileSync(rejectedFile, JSON.stringify({ status: e.status, message: e.message.replace(/^Venice HTTP \d+: /, '').slice(0, 300) }));
      }
      // 429 means the request was not served, so waiting and sending it again costs nothing extra.
      if (e instanceof VeniceError && e.status === 429 && attempt < 4) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      if (errorsLogged++ < 10) console.error(`  call failed: ${(e as Error).name}: ${(e as Error).message.slice(0, 200)}`);
      throw e;
    }
  }
};

function isCached(req: LlmRequest): boolean {
  const k = requestKey(req);
  return existsSync(resolve(CACHE_DIR, model, `${k}.json`)) || existsSync(resolve(rejectedDir, `${k}.json`));
}

function costEstimate(reqs: LlmRequest[], outTokens: number, assumeUncached = false): { usd: number; uncached: number } {
  const { in: pin, out: pout } = modelInfo(model);
  let usd = 0;
  let uncached = 0;
  for (const r of reqs) {
    if (!assumeUncached && isCached(r)) continue;
    uncached++;
    usd += (((r.system.length + r.user.length) / 3.5) * pin + outTokens * pout) / 1e6;
  }
  return { usd, uncached };
}

const splitName: string = split;
let balanceAfter: number | null = null;
let spentNow = 0;
/** Adds this run's spend to the ledger: tracked cost or the drop in balance, whichever is larger. */
async function record(): Promise<void> {
  balanceAfter = await veniceBalance(apiKey).catch(() => null);
  const tracked = budget.spent + budget.unaccounted;
  const drop = balanceBefore !== null && balanceAfter !== null ? balanceBefore - balanceAfter : 0;
  spentNow = Math.max(tracked, drop);
  ledger.spentUsd += spentNow;
  ledger.runs.push({
    at: new Date().toISOString(),
    split: splitName,
    model,
    usd: r4(spentNow) ?? 0,
    balanceBeforeUsd: balanceBefore,
    balanceAfterUsd: balanceAfter,
    iteration,
  });
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2));
}
let estimate = 0;
let lastPct = -1;
const t0 = performance.now();
let ev: SplitEvaluation;
try {
  ev = await evaluateSplit(steps, {
    transport,
    mindact,
    playground,
    concurrency,
    trees: workerTrees(threads, resolve(BENCH_DIR, '.cache', 'trees', `${split}.jsonl`)),
    vocab,
    tau,
    onPlan: ({ goals, ranks, pickgoalProxy }) => {
      const g = costEstimate(goals, EXPECTED_GOAL_OUT);
      const r = costEstimate(ranks, EXPECTED_RANK_OUT);
      // pickgoal prompts depend on the goal replies, so the fullgoal prompts stand in, all counted as new calls.
      const p = costEstimate(pickgoalProxy, EXPECTED_RANK_OUT, g.uncached > 0);
      estimate = (g.usd + r.usd + p.usd) * PRICE_MARGIN;
      console.log(
        `${split}: ${steps.length} steps, ${goals.length} tasks, ${playground.size} playground tasks; ` +
          `new calls ~${g.uncached + r.uncached + p.uncached} of ${goals.length + ranks.length + pickgoalProxy.length}; ` +
          `estimate ${estimate.toFixed(4)} USD (remaining ${remaining.toFixed(4)})`,
      );
      if (estimate > remaining) throw new Error(`estimated spend ${estimate.toFixed(4)} USD is over the remaining cap ${remaining.toFixed(4)} USD`);
    },
    onProgress: (what, done, of) => {
      const pct = Math.floor((done / of) * 10);
      if (pct !== lastPct || done === of) {
        lastPct = done === of ? -1 : pct;
        console.log(`  ${what} ${done}/${of}  (${((performance.now() - t0) / 1000).toFixed(0)} s, spent ${budget.spent.toFixed(4)} USD)`);
      }
    },
    stopReason: () => stopped,
  });
} catch (e) {
  await record();
  console.error(`aborted: ${(e as Error).message}`);
  process.exit(1);
}
if (stopped) {
  await record();
  console.error(`stopped: ${stopped}`);
  process.exit(1);
}

await record();

let commit = 'unknown';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: BENCH_DIR, encoding: 'utf8' }).trim();
  const dirty = execFileSync('git', ['status', '--porcelain', '--', 'src', '../packages/engine/src'], { cwd: BENCH_DIR, encoding: 'utf8' }).trim();
  if (dirty) commit += '+dirty';
} catch {
  // not a git checkout
}

const createdAt = new Date().toISOString();
const summary = summarize(ev);
const stepCols = ['taskId', 'step', 'op', 'unreachable', 'nCands', ...METHODS, ...REGIMES.map((r) => `deck_${r}`), ...REGIMES.map((r) => `gated_${r}`)];
const result = {
  split,
  iteration,
  model,
  createdAt,
  code: commit,
  taskLimit,
  config: {
    gateTaus: GATE_TAUS,
    gateValueRules: VALUE_RULES,
    tau: ev.gate.tau,
    tauSource,
    shortGoal: {
      rule: 'task text lowercased, diacritics dropped; tokens with a digit keep inner punctuation, other tokens split at non-letters; NLTK English stopwords removed; word order kept',
      stopwords: STOPWORDS.size,
      completionK: COMPLETION_K,
      voiceGoal: VOICE_GOAL,
      vocab: {
        source: `${vocabFile.dataset} ${vocabFile.split} confirmed_task`,
        revision: vocabFile.revision,
        tasks: vocabFile.tasks,
        excluded: vocabFile.excluded,
        words: vocab.length,
        order: 'all tokens of the train task texts, most frequent first',
      },
    },
    candidateSet: 'els passing inFilter with bbox w > 0 and h > 0, DOM order; scans use reading order',
    deckK: DECK_K,
    llmTopK: LLM_TOP_K,
    blend: { withGoal: BLEND_WITH_GOAL, withoutGoal: BLEND_WITHOUT_GOAL },
    maxTokens: MAX_TOKENS,
    temperature: 0,
    maxLlmChips: MAX_LLM_CHIPS,
    macroMaxActions: MACRO_MAX_ACTIONS,
    noise: { default: DEFAULT_NOISE, low: NOISE_LOW },
    intervalsS: INTERVALS_S,
  },
  ...summary,
  spend: {
    capUsd: maxUsd,
    estimateUsd: r4(estimate),
    freshUsd: r4(spentNow),
    trackedUsd: r4(budget.spent + budget.unaccounted),
    priceMargin: PRICE_MARGIN,
    freshCalls: fresh,
    cachedCalls: cached,
    rejectedCalls: rejected,
    iteration,
    iterationUsd: r4(spentBefore + spentNow),
    ledgerTotalUsd: r4(ledger.spentUsd),
    balanceBeforeUsd: balanceBefore,
    balanceAfterUsd: balanceAfter,
    runs: ledger.runs.filter((r) => r.split === splitName && inIteration(r)),
    seconds: Math.round((performance.now() - t0) / 1000),
  },
  tasks: ev.tasks.map((t) => ({
    taskId: t.taskId,
    website: t.website,
    nSteps: t.nSteps,
    unreachableSteps: t.unreachableSteps,
    pick: { position: t.pick.position, jaccard: r4(t.pick.jaccard), goal: t.pick.goal, status: t.pick.status },
    sayGoal: { text: t.say.text, typedSteps: t.say.typed.steps, typedPlainSteps: t.say.typedPlain.steps, voiceSteps: t.say.voice.steps },
    steps: Object.fromEntries(METHODS.map((m) => [m, r4(t.all[m].steps)])),
    reachableSteps: Object.fromEntries(METHODS.map((m) => [m, r4(t.reachable[m].steps)])),
  })),
  steps: {
    columns: stepCols,
    rows: ev.steps.map((s) => [
      s.taskId,
      s.step,
      s.op,
      s.unreachable,
      s.nCands,
      ...METHODS.map((m) => r4(s.costs[m].steps)),
      ...REGIMES.map((r) => (s.deck[r] ? (s.deck[r]!.pos ?? s.deck[r]!.via) : null)),
      ...REGIMES.map((r) => (s.gated[r] ? (s.gated[r]!.pos ?? s.gated[r]!.via) : null)),
    ]),
  },
};
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${JSON.stringify(result, null, 1)}\n`);
console.log(`wrote ${outPath}`);

// Playground: per-task table, and the short-goal fields in each task.json (the first iteration's fields are left as they are).
if (playground.size > 0) {
  const cols = ['taskId', 'website', 'task', 'nSteps', 'unreachableSteps', 'pickPosition', 'sayGoal', 'sayGoalTypedSteps', ...METHODS];
  const rows = playgroundIds
    .map((id) => ev.tasks.find((t) => t.taskId === id))
    .filter((t) => t !== undefined)
    .map((t) => [
      t.taskId,
      t.website,
      t.task,
      t.nSteps,
      t.unreachableSteps,
      t.pick.position,
      t.say.text,
      t.say.typed.steps,
      ...METHODS.map((m) => r4(t.all[m].steps)),
    ]);
  const pgPath = resolve(dirname(outPath), 'playground_tasks.json');
  writeFileSync(pgPath, `${JSON.stringify({ split, iteration, model, createdAt, code: commit, columns: cols, rows }, null, 1)}\n`);
  console.log(`wrote ${pgPath}`);

  for (const id of playground) {
    const file = resolve(playgroundDir, id, 'task.json');
    if (!existsSync(file)) continue;
    const task = JSON.parse(readFileSync(file, 'utf8')) as { steps: { step: number; els: El[] }[]; [k: string]: unknown };
    const preds = ev.predictions.get(id) ?? [];
    const t = ev.tasks.find((x) => x.taskId === id)!;
    task.sayGoal = { text: t.say.text, typedSteps: t.say.typed.steps, voiceSteps: t.say.voice.steps };
    task.predictionsSaygoal = task.steps.map((s) => {
      const p = preds.find((x) => x.step === s.step && x.regime === 'saygoal_typed');
      return p
        ? exportPrediction(p, s.els)
        : { step: s.step, regime: 'saygoal_typed', goal: null, status: 'error', deck: [], probs: {}, values: {}, model, createdAt };
    });
    writeFileSync(file, `${JSON.stringify(task, null, 1)}\n`);
  }
  console.log(`wrote sayGoal and predictionsSaygoal into ${playground.size} task.json files under ${playgroundDir}`);
}

function exportPrediction(p: Prediction, els: El[]) {
  const where = new Map(els.map((el, i) => [el.id, i]));
  const ref = (candIdx: number) => {
    const el = p.cands[candIdx];
    const idx = where.get(el.id);
    if (idx === undefined) throw new Error(`element ${el.id} of step ${p.step} is missing from task.json`);
    return { idx, elId: el.id };
  };
  const card = (c: Card) => ({
    kind: c.kind,
    label: c.label,
    ...ref(c.idx),
    op: c.op,
    ...(c.value !== undefined ? { value: c.value } : {}),
    ...(c.actions ? { actions: c.actions.map((a) => ({ ...ref(a.idx), op: a.op, ...(a.value !== undefined ? { value: a.value } : {}) })) } : {}),
  });
  const top = p.probs
    .map((x, i) => [x, i] as const)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, TOP_PROBS);
  return {
    step: p.step,
    regime: p.regime,
    goal: p.goal,
    status: p.status,
    deck: p.deck.map(card),
    probs: Object.fromEntries(top.map(([x, i]) => [p.cands[i].id, Math.round(x * 1e5) / 1e5])),
    values: Object.fromEntries(Object.entries(p.values).map(([i, vs]) => [p.cands[Number(i)].id, vs])),
    model,
    createdAt,
  };
}

console.log(
  `\nfresh spend ${spentNow.toFixed(4)} USD (${fresh} new calls, ${cached} cached); iteration ${iteration} ` +
    `${(spentBefore + spentNow).toFixed(4)} / ${maxUsd}; tau ${JSON.stringify(ev.gate.tau)} (${tauSource}); ` +
    `balance ${balanceBefore} -> ${balanceAfter}`,
);
const pad = (s: unknown, w: number) => String(s ?? '-').padEnd(w);
console.log(`\n${pad('method', 24)}${pad('task mean', 11)}${pad('task med', 10)}${pad('reach mean', 12)}${pad('CLICK', 8)}${pad('TYPE', 8)}${pad('SELECT', 8)}x rowcol`);
for (const m of METHODS) {
  const s = summary.methods[m];
  console.log(
    `${pad(m, 24)}${pad(s.perTask.all.mean, 11)}${pad(s.perTask.all.median, 10)}${pad(s.perTask.reachable.mean, 12)}` +
      `${pad(s.perOp.CLICK.reachable.mean, 8)}${pad(s.perOp.TYPE.reachable.mean, 8)}${pad(s.perOp.SELECT.reachable.mean, 8)}${s.vsRowcol.all.ratioOfMeans}`,
  );
}
process.exit(0);
