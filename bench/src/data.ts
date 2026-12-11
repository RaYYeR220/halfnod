import { createReadStream } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import type { Step } from '@halfnod/engine';

export const BENCH_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = resolve(BENCH_DIR, 'data');

/** bench/data/<split>.jsonl.gz unless a path to a file is given. */
export function splitPath(splitOrPath: string): string {
  return splitOrPath.endsWith('.jsonl.gz') ? resolve(splitOrPath) : resolve(DATA_DIR, `${splitOrPath}.jsonl.gz`);
}

export async function* readSteps(splitOrPath: string): AsyncGenerator<Step> {
  const src = createReadStream(splitPath(splitOrPath));
  const gunzip = createGunzip();
  src.on('error', (e) => gunzip.destroy(e));
  const lines = createInterface({ input: src.pipe(gunzip), crlfDelay: Infinity });
  const failed = new Promise<never>((_, reject) => gunzip.on('error', reject));
  failed.catch(() => {});
  const it = lines[Symbol.asyncIterator]();
  while (true) {
    const next = await Promise.race([it.next(), failed]);
    if (next.done) break;
    if (next.value.trim()) yield JSON.parse(next.value) as Step;
  }
}

export async function loadSteps(splitOrPath: string): Promise<Step[]> {
  const out: Step[] = [];
  for await (const s of readSteps(splitOrPath)) out.push(s);
  return out;
}

/** Indices of the step's gold target elements. */
export function targetIndices(step: Step): number[] {
  const ids = new Set(step.target);
  const out: number[] = [];
  step.els.forEach((el, i) => {
    if (ids.has(el.id)) out.push(i);
  });
  return out;
}

export function arg(name: string, fallback?: string): string | undefined {
  const argv = process.argv.slice(2);
  const i = argv.indexOf(`--${name}`);
  if (i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--')) return argv[i + 1];
  const eq = argv.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : fallback;
}

export function flag(name: string): boolean {
  return process.argv.slice(2).includes(`--${name}`);
}
