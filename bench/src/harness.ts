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
import { sayGoal, typedGoalParts, voiceGoalParts, type SayGoal } from './saygoal';
import {
  DECK_K,
  GATE_TAUS,
  NOISE_LOW,
  VALUE_RULES,
  buildDeck,
  candidates,
  goalVocab,
  halfnodDeckOutcome,
  halfnodGatedOutcome,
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
  type DeckOutcome,
  type GoldStep,
  type HalfnodInput,
  type Part,
  type Reach,
  type Unreachable,
  type ValueRule,
} from './methods';

/**
 * How the user's goal reaches the ranker. nogoal: none. pickgoal: one of six model
 * suggestions, chosen once. saygoal_typed / saygoal_voice: a short goal (the task without
 * stopwords) typed once on a predictive scanning keyboard / dictated once. fullgoal: the
 * task text for free (upper bound).
 */
export type Regime = 'nogoal' | 'pickgoal' | 'saygoal_typed' | 'saygoal_voice' | 'fullgoal';
export const REGIMES: readonly Regime[] = ['nogoal', 'pickgoal', 'saygoal_typed', 'saygoal_voice', 'fullgoal'];
/** The regimes of the first benchmark iteration. */
export const V1_REGIMES: readonly Regime[] = ['nogoal', 'pickgoal', 'fullgoal'];

/** Goal given to the ranker; both saygoal regimes give it the same short goal, so they share one ranking. */
export type Source = 'nogoal' | 'pickgoal' | 'saygoal' | 'fullgoal';
export const SOURCES: readonly Source[] = ['nogoal', 'pickgoal', 'saygoal', 'fullgoal'];
export const sourceOf = (r: Regime): Source => (r === 'saygoal_typed' || r === 'saygoal_voice' ? 'saygoal' : r);

export type Ui = 'tree' | 'deck' | 'gated';
export const UIS: readonly Ui[] = ['tree', 'deck', 'gated'];

/** The methods of the first benchmark iteration; their numbers must not move. */
export const V1_METHODS = [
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

export const METHODS = [
  ...V1_METHODS,
  'halfnod_tree_saygoal_typed',
  'halfnod_tree_saygoal_voice',
  'halfnod_deck_saygoal_typed',
  'halfnod_deck_saygoal_voice',
  'halfnod_gated_nogoal',
  'halfnod_gated_pickgoal',
  'halfnod_gated_saygoal_typed',
  'halfnod_gated_saygoal_voice',
  'halfnod_gated_fullgoal',
] as const;
export type Method = (typeof METHODS)[number];

export const halfnodMethod = (ui: Ui, r: Regime): Method => `halfnod_${ui}_${r}`;
export const treeMethod = (r: Regime): Method => halfnodMethod('tree', r);
export const deckMethod = (r: Regime): Method => halfnodMethod('deck', r);
export const gatedMethod = (r: Regime): Method => halfnodMethod('gated', r);
export const regimeOf = (m: Method): Regime | null => {
  for (const r of REGIMES) if (m.endsWith(`_${r}`) && m.startsWith('halfnod_')) return r;
  return null;
};

/** Steps, presses and expected steps under the two noise levels; entry is the part spent typing values or choosing options. */
export interface StepCost {
  steps: number;
  presses: number;
  noisy: number;
  noisyLow: number;
  entry: number;
}

export interface DeckInfo {
  pos: number | null;
  via: DeckOutcome['via'] | 'covered';
  /** Cards shown (gated deck only). */
  cards?: number;
}

/** Key of one gated deck variant: value-card rule and tau. */
export const gateKey = (tau: number, rule: ValueRule = 'always'): string => `${rule}:${tau.toFixed(2)}`;

export interface StepRecord {
  taskId: string;
  step: number;
  op: Op;
  unreachable: Unreachable | null;
  nCands: number;
  costs: Record<Method, StepCost>;
  deck: Partial<Record<Regime, DeckInfo>>;
  /** Gated deck at the tau in use. */
  gated: Partial<Record<Regime, DeckInfo>>;
  /** Gated deck at every tau and value-card rule tried, per goal source (keys from gateKey). */
  gatedSweep: Partial<Record<Source, Record<string, { cost: StepCost; info: DeckInfo | null }>>>;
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
  say: SayGoal;
  /** Goal entry paid once per task, per regime. */
  goal: Record<Regime, StepCost>;
  /** Per method, the task total over all steps (incl. unreachable charges and the goal entry). */
  all: Record<Method, StepCost>;
  /** The same over reachable steps only (goal entry included). */
  reachable: Record<Method, StepCost>;
  /** Gated deck totals (all steps, goal entry included) at every tau and value-card rule tried. */
  gatedSweep: Record<Regime, Record<string, StepCost>>;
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

export interface GateChoice {
  /** Tau per value-card rule; the gated methods use rule 'always', rule 'tau' is an ablation. */
  tau: Record<ValueRule, number>;
  /** True when it was chosen on this split (lowest mean steps per task, full goal), false when given. */
  tuned: boolean;
  taus: number[];
  rules: ValueRule[];
}

export interface SplitEvaluation {
  steps: StepRecord[];
  tasks: TaskRecord[];
  calls: Record<Source | 'goals', CallStat[]>;
  predictions: Map<string, Prediction[]>;
  mindactMissing: number;
  gate: GateChoice;
  vocabSize: number;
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
  /** Completion vocabulary for typing the short goal (most likely first); none gives the plain keyboard plus enter. */
  vocab?: string[];
  /** Tau per value-card rule for the gated deck; when absent it is tuned on this split's full-goal tasks. */
  tau?: Record<ValueRule, number>;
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
  base: Record<Source, number[] | null>;
  llm: Partial<Record<Source, { probs: number[]; llm: LlmRanking }>>;
}

const zeroCost = (): StepCost => ({ steps: 0, presses: 0, noisy: 0, noisyLow: 0, entry: 0 });

export function costOf(parts: Part[]): StepCost {
  const t = total(parts);
  return {
    steps: t.steps,
    presses: t.presses,
    noisy: parts.reduce((a, p) => a + noisyPart(p, DEFAULT_NOISE), 0),
    noisyLow: parts.reduce((a, p) => a + noisyPart(p, NOISE_LOW), 0),
    entry: parts.reduce((a, p) => a + (p.entry ? p.steps : 0), 0),
  };
}

function add(a: StepCost, b: StepCost): StepCost {
  return {
    steps: a.steps + b.steps,
    presses: a.presses + b.presses,
    noisy: a.noisy + b.noisy,
    noisyLow: a.noisyLow + b.noisyLow,
    entry: a.entry + b.entry,
  };
}

/** Goal entry per regime: the picked suggestion's position, the typed or dictated short goal, or nothing. */
export function goalCosts(pick: Pick<PickInfo, 'cost'>, say: SayGoal): Record<Regime, StepCost> {
  return {
    nogoal: zeroCost(),
    pickgoal: pick.cost,
    saygoal_typed: costOf(typedGoalParts(say)),
    saygoal_voice: costOf(voiceGoalParts(say)),
    fullgoal: zeroCost(),
  };
}

/** The tau with the lowest mean full-goal steps per task under the rule (ties: the smaller tau). */
export function chooseTau(tasks: Pick<TaskRecord, 'gatedSweep'>[], taus: readonly number[], rule: ValueRule = 'always'): number {
  let best = taus[0];
  let bestMean = Infinity;
  for (const tau of taus) {
    const xs = tasks.map((t) => t.gatedSweep.fullgoal[gateKey(tau, rule)].steps);
    const m = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    if (m < bestMean - 1e-9) {
      best = tau;
      bestMean = m;
    }
  }
  return best;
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

function goalFor(s: Source, step: BenchStep, pick: PickInfo | undefined, say: SayGoal | undefined): string | null {
  if (s === 'fullgoal') return step.task;
  if (s === 'pickgoal') return pick?.goal ?? null;
  if (s === 'saygoal') return say?.text || null;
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
  const vocab = opts.vocab ?? [];
  const taus = [...new Set([...GATE_TAUS, ...Object.values(opts.tau ?? {})])].sort((a, b) => a - b);
  const gates = VALUE_RULES.flatMap((rule) => taus.map((tau) => ({ rule, tau, key: gateKey(tau, rule) })));
  const says = new Map(tasks.map((list) => [list[0].taskId, sayGoal(list[0].task, vocab)]));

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
        base: { nogoal: null, pickgoal: null, saygoal: null, fullgoal: null },
        llm: {},
      };
      p.base.nogoal = baseFor(p, null);
      p.base.saygoal = baseFor(p, goalFor('saygoal', step, undefined, says.get(step.taskId)));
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
    ranks: llmSteps.flatMap((p) => [
      rankReq(p, null, p.base.nogoal!),
      rankReq(p, goalFor('saygoal', p.step, undefined, says.get(p.step.taskId)), p.base.saygoal!),
      rankReq(p, p.step.task, p.base.fullgoal!),
    ]),
    pickgoalProxy: llmSteps.map((p) => rankReq(p, p.step.task, p.base.fullgoal!)),
  });

  const calls: SplitEvaluation['calls'] = { goals: [], nogoal: [], pickgoal: [], saygoal: [], fullgoal: [] };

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
    for (const p of list) p.base.pickgoal = baseFor(p, goalFor('pickgoal', p.step, pick, undefined));
  }

  // Rankings: one call per step that needs it and goal source.
  const jobs = llmSteps.flatMap((p) => SOURCES.map((s) => ({ p, s })));
  done = 0;
  await pool(
    jobs,
    conc,
    async ({ p, s }) => {
      const goal = goalFor(s, p.step, picks.get(p.step.taskId), says.get(p.step.taskId));
      const out = await llmRank(goal, { els: p.cands, prev: p.step.prev }, p.base[s]!, opts.transport, llmK);
      p.llm[s] = { probs: out.probs, llm: out.llm };
      calls[s].push({ status: out.llm.status, ms: out.ms, usd: out.usd, scored: p.reach.reason === null });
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
    const say = says.get(first.taskId)!;
    const gold: GoldStep[] = list.map((p) => ({ op: p.step.op, value: p.step.value, cands: p.cands, reach: p.reach }));
    // Last step index completed by a macro taken earlier, per deck UI and goal source (and tau).
    const coveredDeck: Record<Source, number> = { nogoal: -1, pickgoal: -1, saygoal: -1, fullgoal: -1 };
    const coveredGated = Object.fromEntries(SOURCES.map((s) => [s, Object.fromEntries(gates.map((g) => [g.key, -1]))])) as Record<
      Source,
      Record<string, number>
    >;
    const records: StepRecord[] = [];
    const preds: Prediction[] = [];

    for (let at = 0; at < list.length; at++) {
      const p = list[at];
      const { step, cands, reach } = p;
      const costs = {} as Record<Method, StepCost>;
      const deckInfo: StepRecord['deck'] = {};
      const gatedSweep: StepRecord['gatedSweep'] = {};

      const decks: Partial<Record<Source, Card[]>> = {};
      for (const s of SOURCES) {
        const ranked = p.llm[s];
        if (ranked) decks[s] = buildDeck(cands, ranked.probs, ranked.llm, deckK);
      }

      if (reach.reason !== null) {
        const c = costOf(unreachableParts(step, cands));
        for (const m of METHODS) costs[m] = c;
        for (const s of SOURCES) gatedSweep[s] = Object.fromEntries(gates.map((g) => [g.key, { cost: c, info: null }]));
      } else {
        const t = reach.targets;
        costs.linear = costOf(linearParts(step, cands, t));
        costs.rowcol = costOf(rowcolParts(step, cands, t));
        const entry = (ti: number) => baselineEntry(step.op, step.value, cands[ti]);
        const scores = opts.mindact[`${step.taskId}_${step.actionUid ?? ''}`];
        if (!scores) mindactMissing++;
        const halfnod = SOURCES.map(async (s) => {
          const goal = goalFor(s, step, pick, say);
          const ranked = p.llm[s]!;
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
          const deckUi = at <= coveredDeck[s] ? null : halfnodDeckOutcome(inp, decks[s]!, gold, at, trees);
          const gatedUi = gates.map(({ rule, tau, key }) =>
            at <= coveredGated[s][key] ? null : halfnodGatedOutcome(inp, decks[s]!, tau, gold, at, trees, rule),
          );
          return { s, tree: await treeUi, deck: await deckUi, gated: await Promise.all(gatedUi) };
        });
        const [prior, mind, ...hn] = await Promise.all([
          treeParts(trees, p.base.nogoal!, p.order, t, entry),
          treeParts(trees, mindactProbs(cands, scores), p.order, t, entry),
          ...halfnod,
        ]);
        costs.tree_prior = costOf(prior as Part[]);
        costs.tree_mindact = costOf(mind as Part[]);
        for (const h of hn as Awaited<(typeof halfnod)[number]>[]) {
          const regimes = REGIMES.filter((r) => sourceOf(r) === h.s);
          const deckCost = h.deck === null ? zeroCost() : costOf(h.deck.parts);
          const info: DeckInfo = h.deck === null ? { pos: null, via: 'covered' } : { pos: h.deck.deckPos, via: h.deck.via };
          if (h.deck !== null && h.deck.covers > 0) coveredDeck[h.s] = at + h.deck.covers;
          for (const r of regimes) {
            costs[treeMethod(r)] = costOf(h.tree);
            costs[deckMethod(r)] = deckCost;
            deckInfo[r] = info;
          }
          gatedSweep[h.s] = Object.fromEntries(
            gates.map(({ key }, i) => {
              const g = h.gated[i];
              if (g === null) return [key, { cost: zeroCost(), info: { pos: null, via: 'covered' } }];
              if (g.covers > 0) coveredGated[h.s][key] = at + g.covers;
              return [key, { cost: costOf(g.parts), info: { pos: g.deckPos, via: g.via, cards: g.shown ?? 0 } }];
            }),
          );
        }
      }

      records.push({
        taskId: step.taskId,
        step: step.step,
        op: step.op,
        unreachable: reach.reason,
        nCands: cands.length,
        costs,
        deck: deckInfo,
        gated: {},
        gatedSweep,
      });

      if (playground.has(step.taskId)) {
        for (const [s, r] of [
          ['fullgoal', 'fullgoal'],
          ['pickgoal', 'pickgoal'],
          ['saygoal', 'saygoal_typed'],
        ] as const) {
          const ranked = p.llm[s];
          if (!ranked) continue;
          preds.push({
            step: step.step,
            regime: r,
            goal: goalFor(s, step, pick, say),
            status: ranked.llm.status,
            cands,
            deck: decks[s]!,
            probs: ranked.probs,
            values: ranked.llm.values,
          });
        }
      }
      opts.onProgress?.('costs', ++done, nSteps);
    }

    const goal = goalCosts(pick, say);
    const gatedTotals = Object.fromEntries(
      REGIMES.map((r) => [
        r,
        Object.fromEntries(
          gates.map(({ key }) => [key, records.reduce((a, rec) => add(a, rec.gatedSweep[sourceOf(r)]![key].cost), goal[r])]),
        ),
      ]),
    ) as TaskRecord['gatedSweep'];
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
        say,
        goal,
        all: {} as Record<Method, StepCost>,
        reachable: {} as Record<Method, StepCost>,
        gatedSweep: gatedTotals,
      },
    };
  };

  await pool(
    prepared.map((list, ti) => ({ list, ti })),
    opts.taskConcurrency ?? 16,
    ({ list, ti }) => costTask(list, ti),
  );

  // The gated methods use the given tau, or the one with the lowest full-goal steps per task here.
  const tau: Record<ValueRule, number> =
    opts.tau ?? (Object.fromEntries(VALUE_RULES.map((rule) => [rule, chooseTau(perTask.map((x) => x.task), taus, rule)])) as Record<ValueRule, number>);
  for (const x of perTask) {
    for (const rec of x.steps) {
      for (const r of REGIMES) {
        const g = rec.gatedSweep[sourceOf(r)]![gateKey(tau.always)];
        rec.costs[gatedMethod(r)] = g.cost;
        if (g.info) rec.gated[r] = g.info;
      }
    }
    for (const m of METHODS) {
      const r = regimeOf(m);
      let a = r ? x.task.goal[r] : zeroCost();
      let b = a;
      for (const rec of x.steps) {
        a = add(a, rec.costs[m]);
        if (rec.unreachable === null) b = add(b, rec.costs[m]);
      }
      x.task.all[m] = a;
      x.task.reachable[m] = b;
    }
  }

  const stepRecords = perTask.flatMap((x) => x.steps);
  const taskRecords = perTask.map((x) => x.task);
  const predictions = new Map<string, Prediction[]>();
  for (const x of perTask) if (x.preds.length > 0) predictions.set(x.task.taskId, x.preds);

  return {
    steps: stepRecords,
    tasks: taskRecords,
    calls,
    predictions,
    mindactMissing,
    gate: { tau, tuned: opts.tau === undefined, taus, rules: [...VALUE_RULES] },
    vocabSize: new Set(vocab).size,
  };
}

