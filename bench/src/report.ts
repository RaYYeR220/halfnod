import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SplitSummary, Stat } from './aggregate';
import { BENCH_DIR, arg } from './data';
import { METHODS, REGIMES, deckMethod, type Method } from './harness';

// Renders bench/results/summary.md from the results JSON files and nothing else:
// pnpm -F bench report

const dir = resolve(arg('dir', resolve(BENCH_DIR, 'results'))!);
const SPLITS = ['test_website', 'test_task'] as const;

type SplitResult = SplitSummary & {
  split: string;
  model: string;
  createdAt: string;
  code: string;
  taskLimit: number | null;
  config: { deckK: number; llmTopK: number; noise: { default: { e: number; undo: number }; low: { e: number; undo: number } } };
  spend: {
    capUsd: number;
    estimateUsd: number;
    freshUsd: number;
    freshCalls: number;
    cachedCalls: number;
    ledgerTotalUsd: number;
    balanceBeforeUsd: number | null;
    balanceAfterUsd: number | null;
    runs?: { at: string; usd: number; balanceBeforeUsd?: number | null; balanceAfterUsd?: number | null }[];
  };
};

interface PlaygroundTable {
  split: string;
  model: string;
  createdAt: string;
  columns: string[];
  rows: (string | number | null)[][];
}

const LABEL: Record<Method, string> = {
  linear: 'Linear item scan',
  rowcol: 'Row-column scan',
  tree_prior: 'Scan tree, page cues only',
  tree_mindact: 'Scan tree, MindAct ranker (full goal)',
  halfnod_tree_nogoal: 'Halfnod tree, no goal',
  halfnod_tree_pickgoal: 'Halfnod tree, picked goal',
  halfnod_tree_fullgoal: 'Halfnod tree, full goal (upper bound)',
  halfnod_deck_nogoal: 'Halfnod deck, no goal',
  halfnod_deck_pickgoal: 'Halfnod deck, picked goal',
  halfnod_deck_fullgoal: 'Halfnod deck, full goal (upper bound)',
};

const load = <T>(name: string): T | null => {
  const f = resolve(dir, name);
  return existsSync(f) ? (JSON.parse(readFileSync(f, 'utf8')) as T) : null;
};

const f1 = (x: number | null | undefined) => (x === null || x === undefined ? '–' : x.toFixed(1));
const f2 = (x: number | null | undefined) => (x === null || x === undefined ? '–' : x.toFixed(2));
const pct = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `${(x * 100).toFixed(1)}%`);
const mm = (s: Stat) => `${f1(s.mean)} / ${f1(s.median)}`;
const usd = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `$${x.toFixed(4)}`);

function table(head: string[], rows: string[][], align?: ('l' | 'r')[]): string {
  const a = align ?? head.map((_, i) => (i === 0 ? 'l' : 'r'));
  const sep = a.map((x) => (x === 'l' ? ':--' : '--:'));
  return [head, sep, ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
}

function headline(r: SplitResult): string {
  const rows = METHODS.map((m) => {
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

function perOp(r: SplitResult): string {
  const rows = METHODS.map((m) => {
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

function noise(r: SplitResult): string {
  const rows = METHODS.map((m) => {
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

function deck(r: SplitResult): string {
  const rows = REGIMES.map((g) => {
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

function unreachable(results: SplitResult[]): string {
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

function pickgoal(results: SplitResult[]): string {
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

function llm(results: SplitResult[]): string {
  const rows: string[][] = [];
  for (const r of results) {
    for (const k of ['goals', ...REGIMES] as const) {
      const c = r.llm[k];
      const st = Object.entries(c.statuses)
        .map(([s, n]) => `${s} ${n}`)
        .join(', ');
      rows.push([r.split, k, String(c.calls), pct(c.parseOkRate), st, c.medianMs === null ? '–' : `${c.medianMs} ms`, usd(c.usd)]);
    }
  }
  return table(['Split', 'Calls', 'Count', 'Parse ok', 'Statuses', 'Median latency', 'Cost'], rows);
}

function spend(results: SplitResult[]): string {
  const money = (x: number | null | undefined) => (x === null || x === undefined ? '–' : `$${x.toFixed(4)}`);
  const rows = results.map((r) => {
    const paid = (r.spend.runs ?? []).filter((x) => x.usd > 0);
    const withBalance = paid.filter((x) => typeof x.balanceBeforeUsd === 'number' && typeof x.balanceAfterUsd === 'number');
    return [
      r.split,
      r.model,
      usd(r.usd.total),
      usd(paid.reduce((a, x) => a + x.usd, 0)),
      String(paid.length),
      money(withBalance[0]?.balanceBeforeUsd),
      money(withBalance[withBalance.length - 1]?.balanceAfterUsd),
      `${r.spend.freshCalls} / ${r.spend.cachedCalls}`,
      usd(r.spend.ledgerTotalUsd),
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
      'Paid by all runs',
      'Cap for all runs',
    ],
    rows,
  );
}

function playgroundTable(p: PlaygroundTable): string {
  const col = (name: string) => p.columns.indexOf(name);
  const show: [string, string][] = [
    ['linear', 'Linear'],
    ['rowcol', 'Row-column'],
    ['halfnod_deck_nogoal', 'Deck, no goal'],
    ['halfnod_deck_pickgoal', 'Deck, picked goal'],
    ['halfnod_deck_fullgoal', 'Deck, full goal'],
    ['halfnod_tree_fullgoal', 'Tree, full goal'],
  ];
  const rows = p.rows.map((r) => [
    String(r[col('website')]),
    String(r[col('task')]).replace(/\|/g, '/'),
    String(r[col('nSteps')]),
    String(r[col('unreachableSteps')]),
    ...show.map(([k]) => f1(r[col(k)] as number)),
  ]);
  return table(['Website', 'Task', 'Steps', 'Unreachable', ...show.map(([, l]) => l)], rows, ['l', 'l', 'r', 'r', ...show.map(() => 'r' as const)]);
}

const results = SPLITS.map((s) => load<SplitResult>(`${s}.json`)).filter((r): r is SplitResult => r !== null);
if (results.length === 0) {
  console.error(`no results in ${dir}`);
  process.exit(1);
}
const pg = load<PlaygroundTable>('playground_tasks.json');
const head = results[0];

const out: string[] = [];
out.push('# Halfnod benchmark results');
out.push('');
out.push(
  'Single-switch scan steps (one step is one scan interval, about one second) to complete Multimodal-Mind2Web tasks, ' +
    'with standard scanning and with Halfnod. Every number below is read from the JSON files in this folder.',
);
out.push('');
out.push(
  results
    .map((r) => `- \`${r.split}.json\`: model \`${r.model}\`, code \`${r.code}\`, run ${r.createdAt}${r.taskLimit ? `, first ${r.taskLimit} tasks only` : ''}`)
    .join('\n'),
);
out.push('');
out.push(
  'All methods scan the same candidates: elements that pass the interactive filter and have a non-empty box. ' +
    'Steps whose target is not a candidate are charged the same for every method (a row-column scan to the last ' +
    'candidate of the target\'s page, plus the text entry) and are counted in "all steps"; "reachable" leaves them out. ' +
    'The full-goal rows are an upper bound: the task text is given for free, as if the goal were set by voice or by a helper.',
);
for (const r of results) {
  out.push('');
  out.push(`## ${r.split}: steps per task`);
  out.push('');
  out.push(headline(r));
  out.push('');
  out.push(`### ${r.split}: steps per action (reachable steps, mean / median; then mean over all steps)`);
  out.push('');
  out.push(perOp(r));
  out.push('');
  out.push(`### ${r.split}: mistimed presses and time`);
  out.push('');
  out.push(
    `Expected steps when a press is mistimed with probability e and each mistake costs an undo of ${r.config.noise.default.undo} steps plus a retry ` +
      '(per selection; text entry retries one character). Seconds are steps times the scan interval.',
  );
  out.push('');
  out.push(noise(r));
  out.push('');
  out.push(`### ${r.split}: deck hits (deck of ${r.config.deckK})`);
  out.push('');
  out.push(deck(r));
}
out.push('');
out.push('## Unreachable steps');
out.push('');
out.push(unreachable(results));
out.push('');
out.push('## Picked goal');
out.push('');
out.push(
  'At the first page of a task the model suggests six goals without seeing the task; the simulated user takes the suggestion ' +
    'with the highest token Jaccard to the task and pays its position in steps once.',
);
out.push('');
out.push(pickgoal(results));
out.push('');
out.push('## Model calls and cost');
out.push('');
out.push(llm(results));
out.push('');
out.push(spend(results));
if (pg) {
  out.push('');
  out.push(`## Playground tasks (${pg.split}, steps per task)`);
  out.push('');
  out.push(playgroundTable(pg));
}
out.push('');
out.push('## Methods');
out.push('');
out.push(
  [
    '- **Linear item scan**: elements in reading order, page by page, with a "next page" item after each viewport page (Switch Control item mode).',
    '- **Row-column scan**: rows, then items in the chosen row, page by page (the usual AAC default).',
    '- **Scan tree, page cues only**: the optimal contiguous scan tree over a goal-free feature ranker.',
    '- **Scan tree, MindAct ranker**: the same tree over MindAct (DeBERTa) candidate scores, normalised over the candidates. MindAct reads the task text, so compare it with the full-goal rows.',
    '- **Halfnod tree**: the optimal scan tree over the feature ranker blended with the language model ranking.',
    `- **Halfnod deck**: the ${head.config.deckK} most likely actions first (a card with a value types or chooses it in one press; a macro can finish the next steps), then "Something else" and the optimal tree over the rest.`,
    '- Text entry: baselines use a row-column keyboard. Halfnod offers value chips first (the model\'s values, then value-like parts of the goal), then a keyboard with word completion from the goal (or from the page without a goal).',
    '- Selects: baselines scan the options; the option position is estimated from the select\'s text, which lists its options. Halfnod offers chips that are visible options first.',
    '- Regimes: no goal (the model sees only the page and previous actions), picked goal (see above), full goal (upper bound).',
  ].join('\n'),
);
out.push('');

const file = resolve(dir, 'summary.md');
writeFileSync(file, out.join('\n'));
console.log(`wrote ${file}`);
