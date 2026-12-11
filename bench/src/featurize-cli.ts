import { once } from 'node:events';
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FEATURE_NAMES, candidateStep, featurize } from '@halfnod/engine';
import { BENCH_DIR, arg, readSteps, targetIndices } from './data';

// Writes <out>/<split>.<mode>.f32 (little-endian float32, one row per candidate element,
// steps contiguous) and <out>/<split>.<mode>.json (feature names, per-step row counts and
// target indices) for mode = goal (task text as goal) and nogoal. Elements are restricted to
// candidates (inFilter) first; rawTargets counts gold ids before that restriction.

const split = arg('split');
if (!split) {
  console.error('usage: tsx src/featurize-cli.ts --split <name|path.jsonl.gz> [--out dir]');
  process.exit(2);
}
const name = split.replace(/^.*[\\/]/, '').replace(/\.jsonl\.gz$/, '');
const outDir = resolve(arg('out', resolve(BENCH_DIR, '.cache', 'feats'))!);
mkdirSync(outDir, { recursive: true });

const modes = ['goal', 'nogoal'] as const;
const streams = Object.fromEntries(modes.map((m) => [m, createWriteStream(resolve(outDir, `${name}.${m}.f32`))]));
const steps: { taskId: string; step: number; op: string; n: number; target: number[]; rawTargets: number }[] = [];
let rows = 0;

for await (const raw of readSteps(split)) {
  const step = candidateStep(raw);
  for (const m of modes) {
    const feats = featurize(step, m === 'goal' ? step.task : null);
    const buf = new Float32Array(feats.length * FEATURE_NAMES.length);
    feats.forEach((row, i) => buf.set(row, i * FEATURE_NAMES.length));
    if (!streams[m].write(Buffer.from(buf.buffer))) await once(streams[m], 'drain');
  }
  const target = targetIndices(step);
  steps.push({ taskId: step.taskId, step: step.step, op: step.op, n: step.els.length, target, rawTargets: raw.target.length });
  rows += step.els.length;
}

for (const m of modes) {
  streams[m].end();
  await once(streams[m], 'finish');
  const meta = { split: name, mode: m, names: FEATURE_NAMES, rows, steps };
  writeFileSync(resolve(outDir, `${name}.${m}.json`), JSON.stringify(meta));
}
const withTarget = steps.filter((s) => s.target.length > 0).length;
const noTarget = steps.filter((s) => s.rawTargets === 0).length;
const filtered = steps.length - withTarget - noTarget;
console.log(
  `${name}: ${steps.length} steps, ${withTarget} scored, ${noTarget} without a target, ${filtered} with the target outside the filter; ` +
    `${rows} rows x ${FEATURE_NAMES.length} features -> ${outDir}`,
);
