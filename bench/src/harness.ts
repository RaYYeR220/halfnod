import {
  DEFAULT_NOISE,
  GOAL_WEIGHTS,
  NOGOAL_WEIGHTS,
  buildPrompt,
  featureProbs,
  llmCandidates,
  llmRank,
  type El,
  type LlmRanking,
  type LlmRequest,
  type LlmStatus,
  type Op,
  type Transport,
} from '@halfnod/engine';
import { inlineTrees, type TreeService } from './trees';
import { goalPrompt, parseGoals, pickGoal, type GoalPick } from './goals';
import {
  DECK_K,
  NOISE_LOW,
  buildDeck,
  candidates,
  goalVocab,
  halfnodDeckOutcome,
  halfnodTreeParts,
  linearParts,
  mindactProbs,
  noisyPart,
  pageVocab,
  reachability,
  readingIndices,
  rowcolParts,
  total,
  treeParts,
  baselineEntry,
  unreachableParts,
  whole,
  type BenchStep,
  type Card,
  type GoldStep,
  type HalfnodInput,
  type Part,
  type Reach,
  type Unreachable,
} from './methods';

export type Regime = 'nogoal' | 'pickgoal' | 'fullgoal';
export const REGIMES: readonly Regime[] = ['nogoal', 'pickgoal', 'fullgoal'];

export const METHODS = [
  'linear',
  'rowcol',
  'tree_prior',
  'tree_mindact',
  'halfnod_tree_nogoal',
  'halfnod_tree_pickgoal',
  'halfnod_tree_fullgoal',
  'halfnod_deck_nogoal',
  'halfnod_deck_pickgoal',
  'halfnod_deck_fullgoal',
] as const;
export type Method = (typeof METHODS)[number];

export const treeMethod = (r: Regime): Method => `halfnod_tree_${r}`;
export const deckMethod = (r: Regime): Method => `halfnod_deck_${r}`;

/** Steps, presses and expected steps under the two noise levels. */
export interface StepCost {
  steps: number;
  presses: number;
  noisy: number;
  noisyLow: number;
}

export interface DeckInfo {
  pos: number | null;
  via: 'macro' | 'value-card' | 'card' | 'fallback' | 'covered';
}

export interface StepRecord {
  taskId: string;
  step: number;
  op: Op;
  unreachable: Unreachable | null;
  nCands: number;
  costs: Record<Method, StepCost>;
  deck: Partial<Record<Regime, DeckInfo>>;
}

export interface PickInfo {
  status: LlmStatus;
  suggestions: string[];
  position: number;
  goal: string | null;
  jaccard: number;
  cost: StepCost;
}

export interface TaskRecord {
  taskId: string;
  task: string;
  website: string;
  nSteps: number;
  unreachableSteps: number;
  pick: PickInfo;
  /** Per method, the task total over all steps (incl. unreachable charges and, for pickgoal, the pick). */
  all: Record<Method, StepCost>;
  /** The same over reachable steps only (pick included). */
  reachable: Record<Method, StepCost>;
}

export interface CallStat {
  status: LlmStatus;
  ms: number;
  usd: number;
  scored: boolean;
}

export interface Prediction {
  step: number;
  regime: Regime;
  goal: string | null;
  status: LlmStatus;
  cands: El[];
  deck: Card[];
  probs: number[];
  values: Record<number, string[]>;
}

export interface SplitEvaluation {
  steps: StepRecord[];
  tasks: TaskRecord[];
  calls: Record<Regime | 'goals', CallStat[]>;
  predictions: Map<string, Prediction[]>;
  mindactMissing: number;
}

export interface HarnessOptions {
  transport: Transport;
  /** MindAct scores keyed `${taskId}_${actionUid}` -> {element id: score}. */
  mindact: Record<string, Record<string, number>>;
  /** Tasks whose every step gets LLM calls and predictions (the playground). */
  playground?: ReadonlySet<string>;
  concurrency?: number;
  llmK?: number;
  deckK?: number;
  /** Sees every request before any call is made (estimates, caps); throw to abort. */
  onPlan?: (plan: { goals: LlmRequest[]; ranks: LlmRequest[]; pickgoalProxy: LlmRequest[] }) => void | Promise<void>;
  onProgress?: (what: string, done: number, of: number) => void;
  /** Tree solver; defaults to in-process. */
  trees?: TreeService;
  /** Tasks costed at the same time (default 16). */
  taskConcurrency?: number;
  /** Polled between calls; when it returns a reason the run aborts with that message. */
  stopReason?: () => string | null;
}

interface Prepared {
  step: BenchStep;
  cands: El[];
  reach: Reach;
  order: number[];
  needsLlm: boolean;
  base: Record<Regime, number[] | null>;
  llm: Partial<Record<Regime, { probs: number[]; llm: LlmRanking }>>;
}

const zeroCost = (): StepCost => ({ steps: 0, presses: 0, noisy: 0, noisyLow: 0 });

export function costOf(parts: Part[]): StepCost {
  const t = total(parts);
  return {
    steps: t.steps,
    presses: t.presses,
    noisy: parts.reduce((a, p) => a + noisyPart(p, DEFAULT_NOISE), 0),
    noisyLow: parts.reduce((a, p) => a + noisyPart(p, NOISE_LOW), 0),
  };
}

function add(a: StepCost, b: StepCost): StepCost {
  return { steps: a.steps + b.steps, presses: a.presses + b.presses, noisy: a.noisy + b.noisy, noisyLow: a.noisyLow + b.noisyLow };
}

async function pool<T>(items: T[], n: number, fn: (x: T) => Promise<void>, stop?: () => string | null): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(n, items.length)) }, async () => {
    while (next < items.length) {
      const reason = stop?.();
      if (reason) throw new Error(`stopped: ${reason}`);
      const i = next++;
      await fn(items[i]);
    }
  });
  await Promise.all(workers);
}

export function groupTasks(steps: BenchStep[]): BenchStep[][] {
  const byTask = new Map<string, BenchStep[]>();
  for (const s of steps) {
    const list = byTask.get(s.taskId) ?? [];
    list.push(s);
    byTask.set(s.taskId, list);
  }
  return [...byTask.values()].map((list) => list.sort((a, b) => a.step - b.step));
}

function goalFor(r: Regime, step: BenchStep, pick: PickInfo | undefined): string | null {
  if (r === 'fullgoal') return step.task;
  if (r === 'pickgoal') return pick?.goal ?? null;
  return null;
}

function baseFor(p: Prepared, goal: string | null): number[] {
  const s = { els: p.cands, prev: p.step.prev };
  return goal ? featureProbs(s, goal, GOAL_WEIGHTS) : featureProbs(s, null, NOGOAL_WEIGHTS);
}

/**
 * Runs every method over every step of a split. LLM calls (goal suggestions per task, then
 * one ranking per step and regime) go through the injected transport; everything else is
 * deterministic.
 */
export async function evaluateSplit(all: BenchStep[], opts: HarnessOptions): Promise<SplitEvaluation> {
  const conc = opts.concurrency ?? 6;
  const llmK = opts.llmK;
  const deckK = opts.deckK ?? DECK_K;
  const playground = opts.playground ?? new Set<string>();
  const tasks = groupTasks(all);

  const prepared: Prepared[][] = tasks.map((list) =>
    list.map((step) => {
      const cands = candidates(step.els);
      const reach = reachability(step, cands);
      const p: Prepared = {
        step,
        cands,
        reach,
        order: readingIndices(cands),
        needsLlm: cands.length > 0 && (reach.reason === null || playground.has(step.taskId)),
        base: { nogoal: null, pickgoal: null, fullgoal: null },
        llm: {},
      };
      p.base.nogoal = baseFor(p, null);
      p.base.fullgoal = baseFor(p, step.task);
      return p;
    }),
  );

  // Plan: every request that will be made (pickgoal ranks are approximated by the fullgoal ones).
  const goalReqs = prepared.map((list) => goalPrompt(list[0].step.website, { els: list[0].cands }, list[0].base.nogoal!));
  const rankReq = (p: Prepared, goal: string | null, base: number[]) =>
    buildPrompt(goal, p.step.prev, llmCandidates({ els: p.cands }, base, llmK));
  const llmSteps = prepared.flat().filter((p) => p.needsLlm);
  await opts.onPlan?.({
    goals: goalReqs,
    ranks: llmSteps.flatMap((p) => [rankReq(p, null, p.base.nogoal!), rankReq(p, p.step.task, p.base.fullgoal!)]),
    pickgoalProxy: llmSteps.map((p) => rankReq(p, p.step.task, p.base.fullgoal!)),
  });

  const calls: SplitEvaluation['calls'] = { goals: [], nogoal: [], pickgoal: [], fullgoal: [] };

  // Goal suggestions on each task's first page.
  const picks = new Map<string, PickInfo>();
  let done = 0;
  await pool(
    prepared.map((list, i) => ({ list, req: goalReqs[i] })),
    conc,
    async ({ list, req }) => {
      const first = list[0].step;
      let text = '';
      let status: LlmStatus = 'ok';
      let ms = 0;
      let usd = 0;
      try {
        const r = await opts.transport(req);
        ({ text, ms, usd } = r);
      } catch (e) {
        const name = (e as { name?: unknown } | null)?.name;
        status = name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'error';
      }
      const parsed = status === 'ok' ? parseGoals(text) : { goals: [], status };
      calls.goals.push({ status: parsed.status, ms, usd, scored: true });
      const chosen: GoalPick | null = parsed.status === 'ok' ? pickGoal(parsed.goals, first.task) : null;
      // No usable suggestions: nothing is shown, so nothing is charged and the task runs without a goal.
      const position = chosen?.position ?? 0;
      picks.set(first.taskId, {
        status: parsed.status,
        suggestions: parsed.goals,
        position,
        goal: chosen?.goal ?? null,
        jaccard: chosen?.jaccard ?? 0,
        cost: position > 0 ? costOf([whole({ steps: position, presses: 1 })]) : zeroCost(),
      });
      opts.onProgress?.('goals', ++done, prepared.length);
    },
    opts.stopReason,
  );

  for (const list of prepared) {
    const pick = picks.get(list[0].step.taskId);
    for (const p of list) p.base.pickgoal = baseFor(p, goalFor('pickgoal', p.step, pick));
  }

  // Rankings: one call per step that needs it and regime.
  const jobs = llmSteps.flatMap((p) => REGIMES.map((r) => ({ p, r })));
  done = 0;
  await pool(
    jobs,
    conc,
    async ({ p, r }) => {
      const goal = goalFor(r, p.step, picks.get(p.step.taskId));
      const out = await llmRank(goal, { els: p.cands, prev: p.step.prev }, p.base[r]!, opts.transport, llmK);
      p.llm[r] = { probs: out.probs, llm: out.llm };
      calls[r].push({ status: out.llm.status, ms: out.ms, usd: out.usd, scored: p.reach.reason === null });
      opts.onProgress?.('ranks', ++done, jobs.length);
    },
    opts.stopReason,
  );

  // Costs. Tasks run concurrently so the tree workers stay busy; steps within a task run in order (macros).
  const trees = opts.trees ?? inlineTrees();
  const perTask: { steps: StepRecord[]; task: TaskRecord; preds: Prediction[] }[] = new Array(prepared.length);
  let mindactMissing = 0;
  done = 0;
  const nSteps = all.length;

  const costTask = async (list: Prepared[], ti: number) => {
    const first = list[0].step;
    const pick = picks.get(first.taskId)!;
    const gold: GoldStep[] = list.map((p) => ({ op: p.step.op, value: p.step.value, cands: p.cands, reach: p.reach }));
    const coveredUntil: Record<Regime, number> = { nogoal: -1, pickgoal: -1, fullgoal: -1 };
    const records: StepRecord[] = [];
    const preds: Prediction[] = [];

    for (let at = 0; at < list.length; at++) {
      const p = list[at];
      const { step, cands, reach } = p;
      const costs = {} as Record<Method, StepCost>;
      const deckInfo: StepRecord['deck'] = {};

      const decks: Partial<Record<Regime, Card[]>> = {};
      for (const r of REGIMES) {
        const ranked = p.llm[r];
        if (ranked) decks[r] = buildDeck(cands, ranked.probs, ranked.llm, deckK);
      }

      if (reach.reason !== null) {
        const c = costOf(unreachableParts(step, cands));
        for (const m of METHODS) costs[m] = c;
      } else {
        const t = reach.targets;
        costs.linear = costOf(linearParts(step, cands, t));
        costs.rowcol = costOf(rowcolParts(step, cands, t));
        const entry = (ti: number) => baselineEntry(step.op, step.value, cands[ti]);
        const scores = opts.mindact[`${step.taskId}_${step.actionUid ?? ''}`];
        if (!scores) mindactMissing++;
        const halfnod = REGIMES.map(async (r) => {
          const goal = goalFor(r, step, pick);
          const ranked = p.llm[r]!;
          const inp: HalfnodInput = {
            op: step.op,
            value: step.value,
            cands,
            reach,
            order: p.order,
            probs: ranked.probs,
            llm: ranked.llm,
            goal,
            vocab: goal ? goalVocab(goal) : pageVocab(cands),
          };
          const treeUi = halfnodTreeParts(inp, trees);
          const deckUi = at <= coveredUntil[r] ? null : halfnodDeckOutcome(inp, decks[r]!, gold, at, trees);
          return { r, tree: await treeUi, deck: await deckUi };
        });
        const [prior, mind, ...hn] = await Promise.all([
          treeParts(trees, p.base.nogoal!, p.order, t, entry),
          treeParts(trees, mindactProbs(cands, scores), p.order, t, entry),
          ...halfnod,
        ]);
        costs.tree_prior = costOf(prior as Part[]);
        costs.tree_mindact = costOf(mind as Part[]);
        for (const h of hn as Awaited<(typeof halfnod)[number]>[]) {
          costs[treeMethod(h.r)] = costOf(h.tree);
          if (h.deck === null) {
            costs[deckMethod(h.r)] = zeroCost();
            deckInfo[h.r] = { pos: null, via: 'covered' };
          } else {
            costs[deckMethod(h.r)] = costOf(h.deck.parts);
            deckInfo[h.r] = { pos: h.deck.deckPos, via: h.deck.via };
            if (h.deck.covers > 0) coveredUntil[h.r] = at + h.deck.covers;
          }
        }
      }

      records.push({ taskId: step.taskId, step: step.step, op: step.op, unreachable: reach.reason, nCands: cands.length, costs, deck: deckInfo });

      if (playground.has(step.taskId)) {
        for (const r of ['fullgoal', 'pickgoal'] as const) {
          const ranked = p.llm[r];
          if (!ranked) continue;
          preds.push({
            step: step.step,
            regime: r,
            goal: goalFor(r, step, pick),
            status: ranked.llm.status,
            cands,
            deck: decks[r]!,
            probs: ranked.probs,
            values: ranked.llm.values,
          });
        }
      }
      opts.onProgress?.('costs', ++done, nSteps);
    }

    const allTotals = {} as Record<Method, StepCost>;
    const reachTotals = {} as Record<Method, StepCost>;
    for (const m of METHODS) {
      let a = m.endsWith('_pickgoal') ? pick.cost : zeroCost();
      let b = a;
      for (const rec of records) {
        a = add(a, rec.costs[m]);
        if (rec.unreachable === null) b = add(b, rec.costs[m]);
      }
      allTotals[m] = a;
      reachTotals[m] = b;
    }
    perTask[ti] = {
      steps: records,
      preds,
      task: {
        taskId: first.taskId,
        task: first.task,
        website: first.website,
        nSteps: list.length,
        unreachableSteps: records.filter((r) => r.unreachable !== null).length,
        pick,
        all: allTotals,
        reachable: reachTotals,
      },
    };
  };

  await pool(
    prepared.map((list, ti) => ({ list, ti })),
    opts.taskConcurrency ?? 16,
    ({ list, ti }) => costTask(list, ti),
  );

  const stepRecords = perTask.flatMap((x) => x.steps);
  const taskRecords = perTask.map((x) => x.task);
  const predictions = new Map<string, Prediction[]>();
  for (const x of perTask) if (x.preds.length > 0) predictions.set(x.task.taskId, x.preds);

  return { steps: stepRecords, tasks: taskRecords, calls, predictions, mindactMissing };
}

