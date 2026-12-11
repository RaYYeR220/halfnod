import type { LlmStatus, Op } from '@halfnod/engine';
import {
  METHODS,
  REGIMES,
  SOURCES,
  deckMethod,
  gatedMethod,
  regimeOf,
  gateKey,
  type CallStat,
  type Method,
  type Regime,
  type Source,
  type SplitEvaluation,
  type StepCost,
} from './harness';

export const INTERVALS_S = [0.52, 1.0, 1.5] as const;
const OPS: readonly Op[] = ['CLICK', 'TYPE', 'SELECT'];

export interface Stat {
  n: number;
  mean: number | null;
  median: number | null;
}

export const r4 = (x: number | null): number | null => (x === null || !Number.isFinite(x) ? null : Math.round(x * 1e4) / 1e4);

export function stat(xs: number[]): Stat {
  if (xs.length === 0) return { n: 0, mean: null, median: null };
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  const median = s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  return { n: xs.length, mean: r4(xs.reduce((a, b) => a + b, 0) / xs.length), median: r4(median) };
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;
}

export interface Ratio {
  /** Mean over tasks of rowcol steps / method steps. */
  meanOfRatios: number | null;
  /** Mean rowcol steps per task / mean method steps per task. */
  ratioOfMeans: number | null;
  tasks: number;
}

function ratio(base: number[], method: number[]): Ratio {
  const pairs = base.map((b, i) => [b, method[i]] as const).filter(([b, m]) => b > 0 && m > 0);
  const mb = mean(pairs.map(([b]) => b));
  const mm = mean(pairs.map(([, m]) => m));
  return {
    meanOfRatios: r4(mean(pairs.map(([b, m]) => b / m))),
    ratioOfMeans: r4(mb !== null && mm ? mb / mm : null),
    tasks: pairs.length,
  };
}

export interface DeckHits {
  /** Reachable CLICK steps of the split. */
  clicks: number;
  pos1: number | null;
  pos2: number | null;
  pos3: number | null;
  /** Completed by a macro chosen at an earlier step. */
  covered: number | null;
  fallback: number | null;
  /** Steps of any op resolved by a deck card or macro, and how. */
  via: Record<string, number>;
  macroCoveredSteps: number;
  typeValueCardHits: number;
  selectValueCardHits: number;
}

/** Gated deck: how often it was shown and what it resolved (reachable steps). */
export interface GateHits {
  steps: number;
  /** Share of reachable steps (not completed by a macro) where at least one card cleared tau. */
  shown: number | null;
  /** Mean cards shown when the deck is shown. */
  meanCards: number | null;
  /** Share of steps with a shown deck that a card or macro resolved. */
  hitWhenShown: number | null;
  via: Record<string, number>;
}

/** Mean steps per task by where they go; the parts add up to the task total. */
export interface Breakdown {
  goal: number | null;
  click: number | null;
  /** TYPE steps: reaching the field plus typing. */
  type: number | null;
  /** Of TYPE steps, the text entry itself (chips, keyboard). */
  typeEntry: number | null;
  select: number | null;
  /** Of SELECT steps, choosing the option. */
  selectEntry: number | null;
  /** Charges for unreachable steps (identical for every method), included in the op columns. */
  unreachable: number | null;
}

export interface MethodSummary {
  perOp: Record<Op, { all: Stat; reachable: Stat }>;
  perStep: { all: Stat; reachable: Stat };
  perTask: { all: Stat; reachable: Stat };
  pressesPerTask: Stat;
  noisyPerTask: { e015: Stat; e005: Stat };
  secondsPerTask: Record<string, Stat>;
  noisySecondsPerTask1s: Stat;
  vsRowcol: { all: Ratio; reachable: Ratio };
  breakdown: Breakdown;
  deck?: DeckHits;
  gate?: GateHits;
}

export interface CallSummary {
  calls: number;
  scoredCalls: number;
  parseOkRate: number | null;
  scoredParseOkRate: number | null;
  statuses: Partial<Record<LlmStatus, number>>;
  medianMs: number | null;
  usd: number | null;
}

function callSummary(cs: CallStat[]): CallSummary {
  const statuses: Partial<Record<LlmStatus, number>> = {};
  for (const c of cs) statuses[c.status] = (statuses[c.status] ?? 0) + 1;
  const scored = cs.filter((c) => c.scored);
  const answered = cs.filter((c) => c.status === 'ok' || c.status === 'malformed').map((c) => c.ms);
  return {
    calls: cs.length,
    scoredCalls: scored.length,
    parseOkRate: r4(mean(cs.map((c) => (c.status === 'ok' ? 1 : 0)))),
    scoredParseOkRate: r4(mean(scored.map((c) => (c.status === 'ok' ? 1 : 0)))),
    statuses,
    medianMs: stat(answered).median === null ? null : Math.round(stat(answered).median as number),
    usd: r4(cs.reduce((a, c) => a + c.usd, 0)),
  };
}

export interface SplitSummary {
  counts: {
    tasks: number;
    steps: number;
    ops: Record<Op, number>;
    reachable: number;
    unreachable: { total: number; byReason: Record<string, number>; byOp: Record<Op, number> };
    tasksWithUnreachable: number;
    mindactMissing: number;
  };
  methods: Record<Method, MethodSummary>;
  pickgoal: {
    tasks: number;
    failed: number;
    meanPosition: number | null;
    positions: Record<string, number>;
    meanJaccard: number | null;
    zeroJaccardTasks: number;
  };
  saygoal: {
    tasks: number;
    vocabSize: number;
    /** Steps to type the short goal on the predictive keyboard (incl. enter), per task. */
    typedSteps: Stat;
    typedPresses: Stat;
    /** The same text on the keyboard without completions. */
    typedPlainSteps: Stat;
    voiceSteps: Stat;
    chars: Stat;
    words: Stat;
    /** The full task text, for comparison. */
    taskChars: Stat;
    taskWords: Stat;
  };
  gate: {
    tau: SplitEvaluation['gate']['tau'];
    tuned: boolean;
    taus: number[];
    rules: SplitEvaluation['gate']['rules'];
    /** Steps per task of the gated deck at each value-card rule and tau (keys from gateKey; all steps, goal entry included). */
    sweep: Record<Regime, Record<string, Stat>>;
  };
  llm: Record<Source | 'goals', CallSummary>;
  usd: { total: number | null; bySource: Record<Source | 'goals', number | null> };
}

export function summarize(ev: SplitEvaluation): SplitSummary {
  const ops = { CLICK: 0, TYPE: 0, SELECT: 0 } as Record<Op, number>;
  const unOps = { CLICK: 0, TYPE: 0, SELECT: 0 } as Record<Op, number>;
  const byReason: Record<string, number> = {};
  for (const s of ev.steps) {
    ops[s.op]++;
    if (s.unreachable) {
      unOps[s.op]++;
      byReason[s.unreachable] = (byReason[s.unreachable] ?? 0) + 1;
    }
  }
  const unreachable = ev.steps.filter((s) => s.unreachable !== null).length;

  const methods = {} as Record<Method, MethodSummary>;
  for (const m of METHODS) {
    const perOp = {} as MethodSummary['perOp'];
    for (const op of OPS) {
      const xs = ev.steps.filter((s) => s.op === op);
      perOp[op] = {
        all: stat(xs.map((s) => s.costs[m].steps)),
        reachable: stat(xs.filter((s) => s.unreachable === null).map((s) => s.costs[m].steps)),
      };
    }
    const tAll = ev.tasks.map((t) => t.all[m]);
    const tReach = ev.tasks.map((t) => t.reachable[m]);
    const regime = regimeOf(m);
    const byTask = (f: (s: (typeof ev.steps)[number]) => number) => {
      const per = new Map<string, number>(ev.tasks.map((t) => [t.taskId, 0]));
      for (const s of ev.steps) per.set(s.taskId, (per.get(s.taskId) ?? 0) + f(s));
      return r4(mean([...per.values()]));
    };
    const breakdown: Breakdown = {
      goal: r4(mean(ev.tasks.map((t) => (regime ? t.goal[regime].steps : 0)))),
      click: byTask((s) => (s.op === 'CLICK' ? s.costs[m].steps : 0)),
      type: byTask((s) => (s.op === 'TYPE' ? s.costs[m].steps : 0)),
      typeEntry: byTask((s) => (s.op === 'TYPE' ? s.costs[m].entry : 0)),
      select: byTask((s) => (s.op === 'SELECT' ? s.costs[m].steps : 0)),
      selectEntry: byTask((s) => (s.op === 'SELECT' ? s.costs[m].entry : 0)),
      unreachable: byTask((s) => (s.unreachable !== null ? s.costs[m].steps : 0)),
    };
    const secondsPerTask: Record<string, Stat> = {};
    for (const iv of INTERVALS_S) secondsPerTask[iv.toFixed(2)] = stat(tAll.map((c) => c.steps * iv));
    const summary: MethodSummary = {
      perOp,
      perStep: {
        all: stat(ev.steps.map((s) => s.costs[m].steps)),
        reachable: stat(ev.steps.filter((s) => s.unreachable === null).map((s) => s.costs[m].steps)),
      },
      perTask: { all: stat(tAll.map((c) => c.steps)), reachable: stat(tReach.map((c) => c.steps)) },
      pressesPerTask: stat(tAll.map((c) => c.presses)),
      noisyPerTask: { e015: stat(tAll.map((c) => c.noisy)), e005: stat(tAll.map((c) => c.noisyLow)) },
      secondsPerTask,
      noisySecondsPerTask1s: stat(tAll.map((c) => c.noisy * 1.0)),
      vsRowcol: {
        all: ratio(
          ev.tasks.map((t) => t.all.rowcol.steps),
          tAll.map((c: StepCost) => c.steps),
        ),
        reachable: ratio(
          ev.tasks.map((t) => t.reachable.rowcol.steps),
          tReach.map((c: StepCost) => c.steps),
        ),
      },
      breakdown,
    };
    methods[m] = summary;
  }

  for (const r of REGIMES) {
    const reachableSteps = ev.steps.filter((s) => s.unreachable === null);
    const clicks = reachableSteps.filter((s) => s.op === 'CLICK');
    const share = (f: (s: (typeof clicks)[number]) => boolean) => (clicks.length ? r4(clicks.filter(f).length / clicks.length) : null);
    const via: Record<string, number> = {};
    for (const s of reachableSteps) {
      const v = s.deck[r]?.via ?? 'none';
      via[v] = (via[v] ?? 0) + 1;
    }
    methods[deckMethod(r)].deck = {
      clicks: clicks.length,
      pos1: share((s) => s.deck[r]?.pos === 1),
      pos2: share((s) => s.deck[r]?.pos === 2),
      pos3: share((s) => s.deck[r]?.pos === 3),
      covered: share((s) => s.deck[r]?.via === 'covered'),
      fallback: share((s) => s.deck[r]?.via === 'fallback'),
      via,
      macroCoveredSteps: via.covered ?? 0,
      typeValueCardHits: reachableSteps.filter((s) => s.op === 'TYPE' && s.deck[r]?.via === 'value-card').length,
      selectValueCardHits: reachableSteps.filter((s) => s.op === 'SELECT' && s.deck[r]?.via === 'value-card').length,
    };
  }

  for (const r of REGIMES) {
    const reachableSteps = ev.steps.filter((s) => s.unreachable === null);
    const via: Record<string, number> = {};
    for (const s of reachableSteps) {
      const v = s.gated[r]?.via ?? 'none';
      via[v] = (via[v] ?? 0) + 1;
    }
    const live = reachableSteps.filter((s) => s.gated[r] && s.gated[r]!.via !== 'covered');
    const shown = live.filter((s) => s.gated[r]!.via !== 'tree');
    const cards = shown.map((s) => s.gated[r]!.cards ?? 0);
    methods[gatedMethod(r)].gate = {
      steps: live.length,
      shown: live.length ? r4(shown.length / live.length) : null,
      meanCards: r4(mean(cards)),
      hitWhenShown: shown.length ? r4(shown.filter((s) => s.gated[r]!.pos !== null).length / shown.length) : null,
      via,
    };
  }

  const says = ev.tasks.map((t) => t.say);
  const saygoal: SplitSummary['saygoal'] = {
    tasks: says.length,
    vocabSize: ev.vocabSize,
    typedSteps: stat(says.map((g) => g.typed.steps)),
    typedPresses: stat(says.map((g) => g.typed.presses)),
    typedPlainSteps: stat(says.map((g) => g.typedPlain.steps)),
    voiceSteps: stat(says.map((g) => g.voice.steps)),
    chars: stat(says.map((g) => g.text.length)),
    words: stat(says.map((g) => g.words)),
    taskChars: stat(ev.tasks.map((t) => t.task.length)),
    taskWords: stat(ev.tasks.map((t) => t.task.split(/\s+/).filter(Boolean).length)),
  };
  const sweep = Object.fromEntries(
    REGIMES.map((r) => [
      r,
      Object.fromEntries(
        ev.gate.rules.flatMap((rule) => ev.gate.taus.map((tau) => [gateKey(tau, rule), stat(ev.tasks.map((t) => t.gatedSweep[r][gateKey(tau, rule)].steps))])),
      ),
    ]),
  ) as SplitSummary['gate']['sweep'];

  const picks = ev.tasks.map((t) => t.pick);
  const ok = picks.filter((p) => p.position > 0);
  const positions: Record<string, number> = {};
  for (const p of ok) positions[String(p.position)] = (positions[String(p.position)] ?? 0) + 1;

  const llm = {} as SplitSummary['llm'];
  const bySource = {} as SplitSummary['usd']['bySource'];
  for (const k of ['goals', ...SOURCES] as const) {
    llm[k] = callSummary(ev.calls[k]);
    bySource[k] = llm[k].usd;
  }

  return {
    counts: {
      tasks: ev.tasks.length,
      steps: ev.steps.length,
      ops,
      reachable: ev.steps.length - unreachable,
      unreachable: { total: unreachable, byReason, byOp: unOps },
      tasksWithUnreachable: ev.tasks.filter((t) => t.unreachableSteps > 0).length,
      mindactMissing: ev.mindactMissing,
    },
    methods,
    pickgoal: {
      tasks: picks.length,
      failed: picks.length - ok.length,
      meanPosition: r4(mean(ok.map((p) => p.position))),
      positions,
      meanJaccard: r4(mean(ok.map((p) => p.jaccard))),
      zeroJaccardTasks: ok.filter((p) => p.jaccard === 0).length,
    },
    saygoal,
    gate: { tau: ev.gate.tau, tuned: ev.gate.tuned, taus: ev.gate.taus, rules: ev.gate.rules, sweep },
    llm,
    usd: { total: r4(Object.values(bySource).reduce<number>((a, b) => a + (b ?? 0), 0)), bySource },
  };
}
