import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Worker } from 'node:worker_threads';
import { optimalTree, treeCost, type Cost } from '@halfnod/engine';

/** Steps/presses to the given positions in the optimal scan tree over p (engine optimalTree + treeCost). */
export interface TreeService {
  costs(p: number[], positions: number[]): Promise<Cost[]>;
  close(): Promise<void>;
}

function solve(p: ArrayLike<number>, positions: ArrayLike<number>): Cost[] {
  const { root } = optimalTree(Array.from(p));
  return Array.from(positions, (i) => treeCost(root, i));
}

/** In-process trees (tests, small runs). */
export function inlineTrees(): TreeService {
  return {
    costs: async (p, positions) => solve(p, positions),
    close: async () => {},
  };
}

function key(p: number[], positions: number[]): string {
  const h = createHash('sha256');
  h.update(Buffer.from(new Float64Array(p).buffer));
  h.update(Buffer.from(new Int32Array(positions).buffer));
  return h.digest('base64url');
}

interface Pending {
  p: Float64Array;
  positions: Int32Array;
  resolve: (c: Cost[]) => void;
  reject: (e: unknown) => void;
}

/**
 * Trees solved on worker threads, with results kept in an append-only cache file so that
 * reruns over the same probabilities do not solve the same O(n³) trees again.
 */
export function workerTrees(n: number, cacheFile?: string): TreeService {
  const cache = new Map<string, Cost[]>();
  if (cacheFile && existsSync(cacheFile)) {
    for (const line of readFileSync(cacheFile, 'utf8').split('\n')) {
      if (!line) continue;
      try {
        const [k, v] = JSON.parse(line) as [string, Cost[]];
        cache.set(k, v);
      } catch {
        // a torn last line from an interrupted run
      }
    }
  }
  if (cacheFile) mkdirSync(dirname(cacheFile), { recursive: true });

  const queue: Pending[] = [];
  const idle: Worker[] = [];
  const busy = new Map<Worker, Pending>();
  const workers: Worker[] = [];

  const pump = () => {
    while (idle.length > 0 && queue.length > 0) {
      const w = idle.pop() as Worker;
      const job = queue.shift() as Pending;
      busy.set(w, job);
      w.postMessage({ p: job.p, positions: job.positions });
    }
  };

  for (let i = 0; i < Math.max(1, n); i++) {
    const w = new Worker(new URL('./tree-worker.ts', import.meta.url));
    w.on('message', (costs: Cost[]) => {
      const job = busy.get(w);
      busy.delete(w);
      idle.push(w);
      job?.resolve(costs);
      pump();
    });
    w.on('error', (e) => {
      const job = busy.get(w);
      busy.delete(w);
      job?.reject(e);
    });
    workers.push(w);
    idle.push(w);
  }

  return {
    costs(p, positions) {
      const k = key(p, positions);
      const hit = cache.get(k);
      if (hit) return Promise.resolve(hit);
      return new Promise<Cost[]>((resolve, reject) => {
        queue.push({
          p: new Float64Array(p),
          positions: new Int32Array(positions),
          resolve: (c) => {
            cache.set(k, c);
            if (cacheFile) appendFileSync(cacheFile, `${JSON.stringify([k, c])}\n`);
            resolve(c);
          },
          reject,
        });
        pump();
      });
    },
    async close() {
      await Promise.all(workers.map((w) => w.terminate()));
    },
  };
}

export { solve as solveTree };
