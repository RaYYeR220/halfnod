import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Breakdown, GateHits, SplitSummary, Stat } from './aggregate';
import { BENCH_DIR, arg } from './data';
import { REGIMES, V1_METHODS, V1_REGIMES, deckMethod, gateKey, gatedMethod, treeMethod, type Method, type Regime, type Ui } from './harness';
import type { ValueRule } from './methods';

// Renders bench/results/summary.md from the results JSON files and nothing else:
// pnpm -F bench report
// Iteration 1: bench/results/<split>.json. Iteration 2: bench/results/v2/<split>.json.

const dir = resolve(arg('dir', resolve(BENCH_DIR, 'results'))!);
const SPLITS = ['test_website', 'test_task'] as const;

interface Spend {
  capUsd: number;
  estimateUsd: number;
  freshUsd: number;
  freshCalls: number;
  cachedCalls: number;
  ledgerTotalUsd: number;
  iterationUsd?: number;
  balanceBeforeUsd: number | null;
  balanceAfterUsd: number | null;
  runs?: { at: string; usd: number; balanceBeforeUsd?: number | null; balanceAfterUsd?: number | null }[];
}

type CallSummary = SplitSummary['llm'][keyof SplitSummary['llm']];

type Result = Omit<SplitSummary, 'saygoal' | 'gate' | 'llm' | 'usd'> & {
  llm: Record<string, CallSummary>;
  usd: { total: number | null };
  split: string;
  model: string;
  createdAt: string;
  code: string;
  taskLimit: number | null;
  config: { deckK: number; llmTopK: number; noise: { default: { e: number; undo: number }; low: { e: number; undo: number } } };
  spend: Spend;
};

type V2Result = Result &
  Pick<SplitSummary, 'saygoal' | 'gate'> & {
    iteration: string;
    config: Result['config'] & {
      tau: Record<ValueRule, number>;
      tauSource: string;
      shortGoal: { stopwords: number; completionK: number; vocab: { tasks: number; words: number; excluded: Record<string, number> } };
    };
  };

interface PlaygroundTable {
  split: string;
  model: string;
  createdAt: string;
  columns: string[];
  rows: (string | number | null)[][];
}

const REGIME_LABEL: Record<Regime, string> = {
  nogoal: 'no goal',
  pickgoal: 'picked goal',
  saygoal_typed: 'short goal, typed',
  saygoal_voice: 'short goal, dictated',
  fullgoal: 'full goal (upper bound)',
};
const UI_LABEL: Record<Ui, string> = { tree: 'Halfnod tree', deck: 'Halfnod deck', gated: 'Halfnod gated deck' };

const LABEL = {
  linear: 'Linear item scan',
  rowcol: 'Row-column scan',
  tree_prior: 'Scan tree, page cues only',
  tree_mindact: 'Scan tree, MindAct ranker (full goal)',
} as Record<Method, string>;
for (const ui of ['tree', 'deck', 'gated'] as const) {
  for (const r of REGIMES) LABEL[`halfnod_${ui}_${r}` as Method] = `${UI_LABEL[ui]}, ${REGIME_LABEL[r]}`;
}

/** Iteration 2 tables: the baselines, then every UI under every goal regime. */
const V2_ROWS: Method[] = [
  'linear',
  'rowcol',
  'tree_prior',
  'tree_mindact',
  ...REGIMES.flatMap((r) => [treeMethod(r), deckMethod(r), gatedMethod(r)]),
];

const load = <T>(name: string): T | null => {
  const f = resolve(dir, name);
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T) : null;
};

const f1 = (x: number | null | undefined) => (x === null || x === undefined ? '–' : x.toFixed(1));
const f2 = (x: number | null | undefined) => (x === null || x === undefined ? '–' : x.toFixed(2));
const sgn = (x: number) => `${x > 0 ? '+' : x < 0 ? '−' : '±'}${Math.abs(x).toFixed(1)}`;
const pct = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `${(x * 100).toFixed(1)}%`);
const mm = (s: Stat) => `${f1(s.mean)} / ${f1(s.median)}`;
const usd = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `$${x.toFixed(4)}`);

function table(head: string[], rows: string[][], align?: ('l' | 'r')[]): string {
  const a = align ?? head.map((_, i) => (i === 0 ? 'l' : 'r'));
  const sep = a.map((x) => (x === 'l' ? ':--' : '--:'));
  return [head, sep, ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
}

const taskMean = (r: Result, m: Method): number | null => r.methods[m]?.perTask.all.mean ?? null;

function headline(r: Result, methods: readonly Method[]): string {
  const rows = methods.map((m) => {
    const s = r.methods[m];
    return [
      LABEL[m],
      mm(s.perTask.all),
      f1(s.perTask.reachable.mean),
      f1(s.secondsPerTask['1.00'].mean),
      f1(s.noisyPerTask.e015.mean),
      f1(s.pressesPerTask.mean),
      `${f2(s.vsRowcol.all.ratioOfMeans)}× / ${f2(s.vsRowcol.all.meanOfRatios)}×`,
    ];
  });
  return table(
    ['Method', 'Steps per task, mean / median', 'Reachable steps only, mean', 'Seconds per task at 1.0 s', 'Noisy steps per task (e=0.15)', 'Presses per task', 'vs row-column: ratio of means / mean of ratios'],
    rows,
  );
}

function perOp(r: Result, methods: readonly Method[]): string {
  const rows = methods.map((m) => {
    const s = r.methods[m].perOp;
    return [LABEL[m], mm(s.CLICK.reachable), mm(s.TYPE.reachable), mm(s.SELECT.reachable), f1(s.CLICK.all.mean), f1(s.TYPE.all.mean), f1(s.SELECT.all.mean)];
  });
  const n = r.methods.linear.perOp;
  return table(
    [
      'Method',
      `CLICK (n=${n.CLICK.reachable.n})`,
      `TYPE (n=${n.TYPE.reachable.n})`,
      `SELECT (n=${n.SELECT.reachable.n})`,
      `CLICK, all (n=${n.CLICK.all.n})`,
      `TYPE, all (n=${n.TYPE.all.n})`,
      `SELECT, all (n=${n.SELECT.all.n})`,
    ],
    rows,
  );
}

function noise(r: Result, methods: readonly Method[]): string {
  const rows = methods.map((m) => {
    const s = r.methods[m];
    return [
      LABEL[m],
      f1(s.perTask.all.mean),
      f1(s.noisyPerTask.e005.mean),
      f1(s.noisyPerTask.e015.mean),
      f1(s.secondsPerTask['0.52'].mean),
      f1(s.secondsPerTask['1.00'].mean),
      f1(s.secondsPerTask['1.50'].mean),
      f1(s.noisySecondsPerTask1s.mean),
    ];
  });
  return table(
    ['Method', 'Steps (no errors)', 'Expected steps, e=0.05', 'Expected steps, e=0.15', 'Seconds at 0.52 s', 'Seconds at 1.0 s', 'Seconds at 1.5 s', 'Seconds at 1.0 s, e=0.15'],
    rows,
  );
}

function deck(r: Result, regimes: readonly Regime[]): string {
  const rows = regimes.map((g) => {
    const d = r.methods[deckMethod(g)].deck!;
    return [
      LABEL[deckMethod(g)],
      String(d.clicks),
      pct(d.pos1),
      pct(d.pos2),
      pct(d.pos3),
      pct((d.pos1 ?? 0) + (d.pos2 ?? 0) + (d.pos3 ?? 0)),
      pct(d.covered),
      pct(d.fallback),
      String(d.typeValueCardHits),
      String(d.selectValueCardHits),
      String(d.macroCoveredSteps),
    ];
  });
  return table(
    ['Deck', 'Reachable clicks', 'Position 1', 'Position 2', 'Position 3', 'In deck', 'Done by a macro', 'Something else', 'TYPE value-card hits', 'SELECT value-card hits', 'Steps done by macros'],
    rows,
  );
}

function unreachable(results: Result[]): string {
  const rows = results.map((r) => {
    const u = r.counts.unreachable;
    return [
      r.split,
      String(r.counts.tasks),
      String(r.counts.steps),
      String(r.counts.reachable),
      `${u.total} (${pct(u.total / r.counts.steps)})`,
      String(u.byReason.outside_filter ?? 0),
      String(u.byReason.empty_target ?? 0),
      String(u.byReason.zero_size ?? 0),
      String(u.byReason.missing ?? 0),
      `${u.byOp.CLICK} / ${u.byOp.TYPE} / ${u.byOp.SELECT}`,
      String(r.counts.tasksWithUnreachable),
    ];
  });
  return table(
    ['Split', 'Tasks', 'Steps', 'Reachable', 'Unreachable', 'Target outside filter', 'No target', 'Zero-size target', 'Target missing', 'Unreachable CLICK / TYPE / SELECT', 'Tasks with one or more'],
    rows,
  );
}

function pickgoal(results: Result[]): string {
  const rows = results.map((r) => {
    const p = r.pickgoal;
    const dist = Object.entries(p.positions)
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');
    return [r.split, String(p.tasks), String(p.failed), f2(p.meanPosition), dist, f2(p.meanJaccard), String(p.zeroJaccardTasks)];
  });
  return table(['Split', 'Tasks', 'No usable suggestions', 'Mean position picked', 'Positions', 'Mean token Jaccard to task', 'Tasks with Jaccard 0'], rows);
}

function llm(results: Result[]): string {
  const rows: string[][] = [];
  for (const r of results) {
    for (const [k, c] of Object.entries(r.llm)) {
      const st = Object.entries(c.statuses)
        .map(([s, n]) => `${s} ${n}`)
        .join(', ');
      rows.push([r.split, k, String(c.calls), pct(c.parseOkRate), st, c.medianMs === null ? '–' : `${c.medianMs} ms`, usd(c.usd)]);
    }
  }
  return table(['Split', 'Call', 'Count', 'Parse ok', 'Statuses', 'Median latency', 'Cost'], rows);
}

function spend(results: Result[], paidAll: string, cap: string): string {
  const rows = results.map((r) => {
    const paid = (r.spend.runs ?? []).filter((x) => x.usd > 0);
    const withBalance = paid.filter((x) => typeof x.balanceBeforeUsd === 'number' && typeof x.balanceAfterUsd === 'number');
    return [
      r.split,
      r.model,
      usd(r.usd.total),
      usd(paid.reduce((a, x) => a + x.usd, 0)),
      String(paid.length),
      usd(withBalance[0]?.balanceBeforeUsd),
      usd(withBalance[withBalance.length - 1]?.balanceAfterUsd),
      `${r.spend.freshCalls} / ${r.spend.cachedCalls}`,
      usd(r.spend.iterationUsd ?? r.spend.ledgerTotalUsd),
      `$${r.spend.capUsd.toFixed(2)}`,
    ];
  });
  return table(
    [
      'Split',
      'Model',
      'All calls at list price',
      'Paid for this split',
      'Paid runs',
      'Balance before the first paid run',
      'Balance after the last paid run',
      'New / cached calls in the run that wrote the file',
      paidAll,
      cap,
    ],
    rows,
  );
}

function playgroundTable(p: PlaygroundTable, show: [string, string][]): string {
  const col = (name: string) => p.columns.indexOf(name);
  const rows = p.rows.map((r) => [
    String(r[col('website')]),
    String(r[col('task')]).replace(/\|/g, '/'),
    String(r[col('nSteps')]),
    String(r[col('unreachableSteps')]),
    ...show.map(([k]) => f1(r[col(k)] as number)),
  ]);
  return table(['Website', 'Task', 'Steps', 'Unreachable', ...show.map(([, l]) => l)], rows, ['l', 'l', 'r', 'r', ...show.map(() => 'r' as const)]);
}

// ---------------------------------------------------------------------------
// Iteration 2

function matrix(r: V2Result): string {
  const cell = (m: Method) => {
    const x = taskMean(r, m);
    return x === null ? '–' : `${f1(x)} (${f2(r.methods[m].vsRowcol.all.ratioOfMeans)}×)`;
  };
  const rows = (['tree', 'deck', 'gated'] as const).map((ui) => [UI_LABEL[ui], ...REGIMES.map((g) => cell(`halfnod_${ui}_${g}` as Method))]);
  const base = taskMean(r, 'rowcol');
  const key = gateKey(r.gate.tau.tau, 'tau');
  rows.push([
    `${UI_LABEL.gated}, value cards gated too (ablation, τ = ${r.gate.tau.tau.toFixed(2)})`,
    ...REGIMES.map((g) => {
      const x = r.gate.sweep[g]?.[key]?.mean;
      return typeof x === 'number' && base !== null ? `${f1(x)} (${f2(base / x)}×)` : '–';
    }),
  ]);
  return [
    `Row-column scan: ${f1(taskMean(r, 'rowcol'))} steps per task; scan tree on page cues only: ${f1(taskMean(r, 'tree_prior'))}. ` +
      'Cells: mean steps per task (all steps, goal entry included) and, in brackets, row-column steps over method steps (ratio of means).',
    '',
    table(['UI', ...REGIMES.map((g) => REGIME_LABEL[g])], rows),
  ].join('\n');
}

/** Iteration 2 methods next to the iteration 1 rows they replace or extend. */
const COMPARE: [Method, Method][] = [
  ['halfnod_gated_nogoal', 'halfnod_deck_nogoal'],
  ['halfnod_gated_nogoal', 'halfnod_tree_nogoal'],
  ['halfnod_gated_pickgoal', 'halfnod_deck_pickgoal'],
  ['halfnod_gated_pickgoal', 'halfnod_tree_pickgoal'],
  ['halfnod_gated_fullgoal', 'halfnod_deck_fullgoal'],
  ['halfnod_gated_fullgoal', 'halfnod_tree_fullgoal'],
  ['halfnod_tree_saygoal_typed', 'halfnod_tree_nogoal'],
  ['halfnod_tree_saygoal_typed', 'halfnod_tree_pickgoal'],
  ['halfnod_gated_saygoal_typed', 'halfnod_tree_nogoal'],
  ['halfnod_tree_saygoal_voice', 'halfnod_tree_nogoal'],
  ['halfnod_tree_saygoal_voice', 'halfnod_tree_pickgoal'],
  ['halfnod_gated_saygoal_voice', 'halfnod_tree_nogoal'],
  ['halfnod_gated_saygoal_voice', 'halfnod_tree_fullgoal'],
];

function deltas(r: V2Result, v1: Result | null): string {
  if (!v1) return '_No iteration 1 results for this split._';
  const rows = COMPARE.map(([m, ref]) => {
    const a = taskMean(r, m);
    const b = taskMean(v1, ref);
    return [
      LABEL[m],
      f1(a),
      LABEL[ref],
      f1(b),
      a !== null && b !== null ? sgn(a - b) : '–',
      a !== null && b !== null && a > 0 ? `${f2(b / a)}×` : '–',
      f1(r.methods[m].noisyPerTask.e015.mean),
      f1(v1.methods[ref].noisyPerTask.e015.mean),
    ];
  });
  return table(
    [
      'Method (iteration 2)',
      'Steps per task',
      'Compared with (iteration 1)',
      'Its steps per task',
      'Change in steps',
      'Iteration 1 steps over iteration 2 steps',
      'Noisy steps (e=0.15)',
      'Its noisy steps',
    ],
    rows,
    ['l', 'r', 'l', 'r', 'r', 'r', 'r', 'r'],
  );
}

function reproduction(r: V2Result, v1: Result | null): string {
  if (!v1) return '';
  let worst = 0;
  for (const m of V1_METHODS) {
    for (const k of ['all', 'reachable'] as const) {
      const a = r.methods[m]?.perTask[k].mean;
      const b = v1.methods[m]?.perTask[k].mean;
      worst = typeof a === 'number' && typeof b === 'number' ? Math.max(worst, Math.abs(a - b)) : Infinity;
      if (!Number.isFinite(worst)) break;
    }
  }
  return worst === 0
    ? `The ${V1_METHODS.length} iteration 1 methods, recomputed in this run, match iteration 1's \`${r.split}.json\` exactly (mean steps per task, all and reachable).`
    : `**The iteration 1 methods, recomputed in this run, differ from iteration 1 by up to ${Number.isFinite(worst) ? worst.toFixed(4) : 'a missing value'} steps per task.**`;
}

function breakdown(r: V2Result): string {
  const rows = V2_ROWS.map((m) => {
    const b: Breakdown = r.methods[m].breakdown;
    const sum = (b.goal ?? 0) + (b.click ?? 0) + (b.type ?? 0) + (b.select ?? 0);
    return [LABEL[m], f1(b.goal), f1(b.click), `${f1(b.type)} (${f1(b.typeEntry)})`, `${f1(b.select)} (${f1(b.selectEntry)})`, f1(sum), f1(b.unreachable)];
  });
  return table(
    ['Method', 'Goal entry', 'CLICK steps', 'TYPE steps (typing the value)', 'SELECT steps (choosing the option)', 'Total', 'Unreachable-step charges (inside the op columns)'],
    rows,
  );
}

function sayStats(results: V2Result[]): string {
  const rows = results.map((r) => {
    const s = r.saygoal;
    return [
      r.split,
      String(s.tasks),
      mm(s.chars),
      mm(s.words),
      `${f1(s.taskChars.mean)} / ${f1(s.taskWords.mean)}`,
      mm(s.typedSteps),
      f1(s.typedPresses.mean),
      mm(s.typedPlainSteps),
      mm(s.voiceSteps),
      String(s.vocabSize),
    ];
  });
  return table(
    [
      'Split',
      'Tasks',
      'Short goal characters, mean / median',
      'Short goal words, mean / median',
      'Task text characters / words, mean',
      'Typed with completions: steps, mean / median',
      'Typed: presses, mean',
      'Typed without completions: steps, mean / median',
      'Dictated: steps, mean / median',
      'Completion vocabulary (train task words)',
    ],
    rows,
  );
}

const RULE_LABEL: Record<ValueRule, string> = { always: 'value cards always shown', tau: 'value cards gated too (ablation)' };

function tauSweep(results: V2Result[]): string {
  const taus = [...new Set(results.flatMap((r) => r.gate.taus))].sort((a, b) => a - b);
  const rules = [...new Set(results.flatMap((r) => r.gate.rules))];
  const cols: { r: V2Result; g: Regime; label: string }[] = [];
  for (const r of results) {
    for (const g of ['fullgoal', 'saygoal_voice', 'nogoal'] as const) {
      cols.push({ r, g, label: `${r.split}, ${REGIME_LABEL[g]}${r.gate.tuned && g === 'fullgoal' ? ' (tuning)' : ''}` });
    }
  }
  const rows = rules.flatMap((rule) =>
    taus.map((t) => {
      const used = results.some((r) => r.gate.tau[rule] === t);
      return [RULE_LABEL[rule], `${t.toFixed(2)}${used ? ' (used)' : ''}`, ...cols.map(({ r, g }) => f1(r.gate.sweep[g]?.[gateKey(t, rule)]?.mean))];
    }),
  );
  return table(['Value cards', 'τ', ...cols.map((c) => c.label)], rows, ['l', 'l', ...cols.map(() => 'r' as const)]);
}

function gateHits(r: V2Result): string {
  const rows = REGIMES.map((g) => {
    const h: GateHits = r.methods[gatedMethod(g)].gate!;
    return [LABEL[gatedMethod(g)], String(h.steps), pct(h.shown), f2(h.meanCards), pct(h.hitWhenShown)];
  });
  return table(['Gated deck', 'Reachable steps (not done by a macro)', 'Deck shown', 'Cards when shown, mean', 'Resolved by a card or macro when shown'], rows);
}

// ---------------------------------------------------------------------------

const results = SPLITS.map((s) => load<Result>(`${s}.json`)).filter((r): r is Result => r !== null);
const v2 = SPLITS.map((s) => load<V2Result>(`v2/${s}.json`)).filter((r): r is V2Result => r !== null);
if (results.length === 0 && v2.length === 0) {
  console.error(`no results in ${dir}`);
  process.exit(1);
}
const v1Of = (split: string) => results.find((r) => r.split === split) ?? null;
const pg = load<PlaygroundTable>('playground_tasks.json');
const pg2 = load<PlaygroundTable>('v2/playground_tasks.json');

const out: string[] = [];
const p = (...lines: string[]) => out.push(...lines);
p('# Halfnod benchmark results', '');
p(
  'Single-switch scan steps (one step is one scan interval, about one second) to complete Multimodal-Mind2Web tasks, ' +
    'with standard scanning and with Halfnod. Every number below is read from the JSON files in this folder: ' +
    'iteration 2 from `v2/*.json`, iteration 1 from `*.json`.',
  '',
);
p(
  'All methods scan the same candidates: elements that pass the interactive filter and have a non-empty box. ' +
    'Steps whose target is not a candidate are charged the same for every method (a row-column scan to the last ' +
    'candidate of the target\'s page, plus the text entry) and are counted in "all steps"; "reachable" leaves them out.',
);

if (v2.length > 0) {
  const tuned = v2.find((r) => r.gate.tuned);
  const sg = v2[0].config.shortGoal;
  p('', '## Iteration 2: realistic goal entry and a gated deck', '');
  p(
    v2
      .map(
        (r) =>
          `- \`v2/${r.split}.json\`: model \`${r.model}\`, code \`${r.code}\`, run ${r.createdAt}${r.taskLimit ? `, first ${r.taskLimit} tasks only` : ''}; ` +
          `gated deck τ = ${r.config.tau.always.toFixed(2)}, ablation τ = ${r.config.tau.tau.toFixed(2)} (${r.config.tauSource})`,
      )
      .join('\n'),
    '',
  );
  p(
    [
      '- **Short goal**: the task text lowercased, without punctuation (numbers, times, dates and prices such as "08817", "2:30" and "$25-60" keep theirs) ' +
        `and without the ${sg.stopwords} NLTK English stopwords, in task order. The ranker and the model get it instead of the task text; ` +
        'value chips come from it (the same extraction as for the full goal, so capitalised names are no longer found) and from the model.',
      `- **Short goal, typed**: entered once per task on the scanning keyboard with a completion row of ${sg.completionK} words ` +
        `from the words of the ${sg.vocab.tasks} Multimodal-Mind2Web train task texts (${sg.vocab.words} words, most frequent first; ` +
        'no test task text is in it), then enter. Its steps are added once per task.',
      '- **Short goal, dictated**: the same short goal by voice dictation, 2 steps once per task (start and stop dictation), with a correct transcript assumed. ' +
        'This is for switch users who can speak (dictation for intent, switch for control).',
      '- **Gated deck**: the deck keeps only the cards whose blended probability is at least τ, plus every card that types or chooses an exact value; ' +
        'when no card qualifies there is no deck and the step starts in the scan tree.' +
        (tuned
          ? ` τ = ${tuned.gate.tau.always.toFixed(2)} is the value in {${tuned.gate.taus.map((t) => t.toFixed(1)).join(', ')}} with the lowest mean steps per task on ${tuned.split} with the full goal; it is then frozen for the other split.`
          : '') +
        ' An ablation gates value cards like the other cards (its τ chosen the same way).',
      '- Picked goal and full goal are as in iteration 1; the full goal is still an upper bound (the task text for free).',
    ].join('\n'),
  );
  for (const r of v2) {
    const v1 = v1Of(r.split);
    p('', `### ${r.split}: steps per task by UI and goal regime`, '', matrix(r));
    p('', `### ${r.split}: all methods`, '', headline(r, V2_ROWS));
    const rep = reproduction(r, v1);
    if (rep) p('', rep);
    p('', `### ${r.split}: change against iteration 1`, '', deltas(r, v1));
    p(
      '',
      `### ${r.split}: where the steps go`,
      '',
      'Mean steps per task. Goal entry is paid once per task; TYPE and SELECT steps include reaching the field, with the entry itself in brackets.',
      '',
      breakdown(r),
    );
    p('', `### ${r.split}: steps per action (reachable steps, mean / median; then mean over all steps)`, '', perOp(r, V2_ROWS));
    p('', `### ${r.split}: deck hits (deck of ${r.config.deckK})`, '', deck(r, REGIMES));
    p('', `### ${r.split}: gated deck`, '', gateHits(r));
  }
  p('', '### Short goal entry', '', sayStats(v2));
  p(
    '',
    '### Gated deck: τ',
    '',
    'Mean steps per task of the gated deck at each τ. Only the tuning column chose τ; the other columns show how much the choice matters.',
    '',
    tauSweep(v2),
  );
  p('', '### Iteration 2: model calls and cost', '', llm(v2), '', spend(v2, 'Paid by all runs in iteration 2', 'Cap for iteration 2'));
  if (pg2) {
    p(
      '',
      `### Iteration 2: playground tasks (${pg2.split}, steps per task)`,
      '',
      playgroundTable(pg2, [
        ['rowcol', 'Row-column'],
        ['sayGoalTypedSteps', 'Typing the short goal'],
        ['halfnod_tree_saygoal_typed', 'Tree, short goal typed'],
        ['halfnod_gated_saygoal_voice', 'Gated, short goal dictated'],
        ['halfnod_gated_fullgoal', 'Gated, full goal'],
      ]),
    );
  }
}

if (results.length > 0) {
  p('', '## Iteration 1', '');
  p(
    results
      .map((r) => `- \`${r.split}.json\`: model \`${r.model}\`, code \`${r.code}\`, run ${r.createdAt}${r.taskLimit ? `, first ${r.taskLimit} tasks only` : ''}`)
      .join('\n'),
    '',
  );
  p('The full-goal rows are an upper bound: the task text is given for free, as if the goal were set by voice or by a helper.');
  for (const r of results) {
    p('', `### ${r.split}: steps per task`, '', headline(r, V1_METHODS));
    p('', `#### ${r.split}: steps per action (reachable steps, mean / median; then mean over all steps)`, '', perOp(r, V1_METHODS));
    p(
      '',
      `#### ${r.split}: mistimed presses and time`,
      '',
      `Expected steps when a press is mistimed with probability e and each mistake costs an undo of ${r.config.noise.default.undo} steps plus a retry ` +
        '(per selection; text entry retries one character). Seconds are steps times the scan interval.',
      '',
      noise(r, V1_METHODS),
    );
    p('', `#### ${r.split}: deck hits (deck of ${r.config.deckK})`, '', deck(r, V1_REGIMES));
  }
  p('', '### Picked goal', '');
  p(
    'At the first page of a task the model suggests six goals without seeing the task; the simulated user takes the suggestion ' +
      'with the highest token Jaccard to the task and pays its position in steps once.',
    '',
    pickgoal(results),
  );
  p('', '### Iteration 1: model calls and cost', '', llm(results), '', spend(results, 'Paid by all runs', 'Cap for all runs'));
  if (pg) {
    p(
      '',
      `### Iteration 1: playground tasks (${pg.split}, steps per task)`,
      '',
      playgroundTable(pg, [
        ['linear', 'Linear'],
        ['rowcol', 'Row-column'],
        ['halfnod_deck_nogoal', 'Deck, no goal'],
        ['halfnod_deck_pickgoal', 'Deck, picked goal'],
        ['halfnod_deck_fullgoal', 'Deck, full goal'],
        ['halfnod_tree_fullgoal', 'Tree, full goal'],
      ]),
    );
  }
}

const all = [...v2, ...results];
p('', '## Unreachable steps', '', unreachable(v2.length > 0 ? v2 : results));
p('', '## Methods', '');
p(
  [
    '- **Linear item scan**: elements in reading order, page by page, with a "next page" item after each viewport page (Switch Control item mode).',
    '- **Row-column scan**: rows, then items in the chosen row, page by page (the usual AAC default).',
    '- **Scan tree, page cues only**: the optimal contiguous scan tree over a goal-free feature ranker.',
    '- **Scan tree, MindAct ranker**: the same tree over MindAct (DeBERTa) candidate scores, normalised over the candidates. MindAct reads the task text, so compare it with the full-goal rows.',
    '- **Halfnod tree**: the optimal scan tree over the feature ranker blended with the language model ranking.',
    `- **Halfnod deck**: the ${all[0].config.deckK} most likely actions first (a card with a value types or chooses it in one press; a macro can finish the next steps), then "Something else" and the optimal tree over the rest.`,
    '- **Halfnod gated deck** (iteration 2): the deck with only the cards that clear τ (value cards always); no deck at all when none does.',
    '- Text entry: baselines use a row-column keyboard. Halfnod offers value chips first (the model\'s values, then value-like parts of the goal), then a keyboard with word completion from the goal (or from the page without a goal).',
    '- Selects: baselines scan the options; the option position is estimated from the select\'s text, which lists its options. Halfnod offers chips that are visible options first.',
    '- Regimes: no goal (the model sees only the page and previous actions), picked goal (one of six suggestions, chosen once), short goal typed or dictated (iteration 2), full goal (upper bound).',
  ].join('\n'),
);
p('');

const file = resolve(dir, 'summary.md');
writeFileSync(file, out.join('\n'));
console.log(`wrote ${file}`);
