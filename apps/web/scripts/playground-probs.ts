/**
 * Writes the full say-goal probabilities of every playground step into the pack, from the benchmark's own
 * harness replayed on its LLM cache. The pack's exported predictions keep only the top 40 probabilities;
 * the scan tree over all candidates needs every one of them to come out as the benchmark built it.
 *
 *   pnpm -F bench exec tsx ../apps/web/scripts/playground-probs.ts
 *
 * Cache only: a request missing from bench/.llm-cache aborts the script, so it never calls the API and
 * never spends anything. It also checks that the replay gives the per-step costs in
 * bench/results/v2/test_website.json before writing. Run node apps/web/scripts/trim-playground.ts after.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { LlmRequest, Transport } from '@halfnod/engine';
import { BENCH_DIR, DATA_DIR, loadSteps } from '../../../bench/src/data';
import { evaluateSplit } from '../../../bench/src/harness';
import { candidates, type BenchStep } from '../../../bench/src/methods';
import { buildVocab } from '../../../bench/src/saygoal';
import { inlineTrees } from '../../../bench/src/trees';
import { CACHE_DIR, requestBody } from '../../../bench/src/venice';

const MODEL = 'openai-gpt-6-luna';
const MAX_TOKENS = 800;
const SPLIT = 'test_website';
const PACK = resolve(BENCH_DIR, '..', 'apps', 'web', 'public', 'playground');
const RESULTS = resolve(BENCH_DIR, 'results', 'v2', `${SPLIT}.json`);
/** Significant digits kept per probability: enough for the tree to come out the same. */
const DIGITS = 10;

const key = (req: LlmRequest) => createHash('sha256').update(JSON.stringify(requestBody(MODEL, req, MAX_TOKENS))).digest('hex');
let misses = 0;
const cacheOnly: Transport = async (req) => {
  const k = key(req);
  const rejected = resolve(CACHE_DIR, MODEL, 'rejected', `${k}.json`);
  if (existsSync(rejected)) throw new Error('rejected by the provider in the benchmark run');
  const file = resolve(CACHE_DIR, MODEL, `${k}.json`);
  if (!existsSync(file)) {
    misses++;
    throw new Error(`not in the cache: ${k}`);
  }
  const hit = JSON.parse(readFileSync(file, 'utf8')) as { text: string; ms: number; usd: number };
  return { text: hit.text, ms: hit.ms, usd: hit.usd };
};

const index = JSON.parse(readFileSync(join(PACK, 'index.json'), 'utf8')) as { tasks: { taskId: string }[] };
const ids = new Set(index.tasks.map((t) => t.taskId));
const steps = ((await loadSteps(SPLIT)) as BenchStep[]).filter((s) => ids.has(s.taskId));
const mindact = JSON.parse(gunzipSync(readFileSync(resolve(DATA_DIR, 'mindact_scores.json.gz'))).toString('utf8')) as Record<
  string,
  Record<string, number>
>;
const vocabFile = JSON.parse(readFileSync(resolve(DATA_DIR, 'train_task_texts.json'), 'utf8')) as { texts: string[] };
const tuned = JSON.parse(readFileSync(resolve(BENCH_DIR, 'results', 'v2', 'test_task.json'), 'utf8')) as {
  gate: { tau: { always: number; tau: number } };
};

console.log(`${steps.length} steps of ${ids.size} playground tasks, replaying on the LLM cache…`);
const ev = await evaluateSplit(steps, {
  transport: cacheOnly,
  mindact,
  playground: ids,
  concurrency: 8,
  trees: inlineTrees(),
  vocab: buildVocab(vocabFile.texts),
  tau: tuned.gate.tau,
});
if (misses > 0) throw new Error(`${misses} requests were not in the cache; nothing written`);

// The replay must give the measured costs, or its probabilities are not the benchmark's.
const results = JSON.parse(readFileSync(RESULTS, 'utf8')) as { steps: { columns: string[]; rows: unknown[][] } };
const col = (c: string) => results.steps.columns.indexOf(c);
const measured = new Map(results.steps.rows.map((r) => [`${r[col('taskId')]}#${r[col('step')]}`, r]));
for (const rec of ev.steps) {
  const row = measured.get(`${rec.taskId}#${rec.step}`);
  if (!row) throw new Error(`no measured row for ${rec.taskId} step ${rec.step}`);
  for (const m of ['rowcol', 'halfnod_tree_saygoal_voice'] as const) {
    if (rec.costs[m].steps !== row[col(m)]) {
      throw new Error(`${rec.taskId} step ${rec.step} ${m}: replay ${rec.costs[m].steps}, measured ${row[col(m)]}`);
    }
  }
}

const round = (x: number) => Number(x.toPrecision(DIGITS));
for (const id of ids) {
  const file = join(PACK, id, 'task.json');
  const task = JSON.parse(readFileSync(file, 'utf8')) as {
    steps: { step: number; els: BenchStep['els'] }[];
    predictionsSaygoal: { step: number; p?: number[] }[];
  };
  const preds = ev.predictions.get(id) ?? [];
  for (const pred of task.predictionsSaygoal) {
    const p = preds.find((x) => x.step === pred.step && x.regime === 'saygoal_typed');
    const step = task.steps.find((s) => s.step === pred.step);
    if (!p || !step) throw new Error(`${id} step ${pred.step}: no say-goal prediction in the replay`);
    const packCands = candidates(step.els).map((el) => el.id);
    if (packCands.join(' ') !== p.cands.map((el) => el.id).join(' ')) throw new Error(`${id} step ${pred.step}: candidates differ from the pack`);
    pred.p = p.probs.map(round);
  }
  writeFileSync(file, `${JSON.stringify(task)}\n`);
}
console.log(`wrote full say-goal probabilities into ${ids.size} task.json files (replay matches the measured costs)`);
