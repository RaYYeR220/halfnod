import type { Cost } from '../types';

/** A scan group over the ordered items lo..hi (inclusive); leaves have no children. */
export interface TreeNode {
  lo: number;
  hi: number;
  children: TreeNode[];
}

const EPS = 1e-6;

/**
 * Optimal contiguous scan tree for items in reading order with probabilities p.
 * G(i,i) = p_i
 * G(i,j) = P(i,j) + min_{i<=k<j} ([k>i]·G(i,k) + G(k+1,j))
 * where the first child is item i alone (k = i) or the group i..k and the rest of the
 * range is scanned after it. Every p gets EPS added so zeros and ties stay finite;
 * ties go to the smallest k. cost is expected steps under the normalised distribution.
 */
export function optimalTree(p: number[]): { cost: number; root: TreeNode } {
  const n = p.length;
  if (n === 0) return { cost: 0, root: { lo: 0, hi: -1, children: [] } };

  const w = p.map((x) => (Number.isFinite(x) && x > 0 ? x : 0) + EPS);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + w[i];

  const g = new Float64Array(n * n);
  const split = new Int32Array(n * n);
  for (let i = 0; i < n; i++) g[i * n + i] = w[i];

  for (let len = 1; len < n; len++) {
    for (let i = 0; i + len < n; i++) {
      const j = i + len;
      const row = i * n;
      let best = g[(i + 1) * n + j];
      let bestK = i;
      for (let k = i + 1; k < j; k++) {
        const v = g[row + k] + g[(k + 1) * n + j];
        if (v < best) {
          best = v;
          bestK = k;
        }
      }
      g[row + j] = prefix[j + 1] - prefix[i] + best;
      split[row + j] = bestK;
    }
  }

  const children = (lo: number, hi: number): TreeNode[] => {
    const out: TreeNode[] = [];
    let i = lo;
    while (i < hi) {
      const k = split[i * n + hi];
      out.push(k === i ? leaf(i) : { lo: i, hi: k, children: children(i, k) });
      i = k + 1;
    }
    out.push(leaf(hi));
    return out;
  };

  const root: TreeNode = n === 1 ? leaf(0) : { lo: 0, hi: n - 1, children: children(0, n - 1) };
  return { cost: g[n - 1] / prefix[n], root };
}

function leaf(i: number): TreeNode {
  return { lo: i, hi: i, children: [] };
}

/** Steps (1-based child position summed over levels) and presses (one per level) to reach item idx. */
export function treeCost(root: TreeNode, idx: number): Cost {
  if (!(idx >= root.lo && idx <= root.hi)) throw new RangeError(`index ${idx} is outside ${root.lo}..${root.hi}`);
  if (root.children.length === 0) return { steps: 1, presses: 1 };
  let steps = 0;
  let presses = 0;
  let node = root;
  while (node.children.length > 0) {
    const pos = node.children.findIndex((c) => idx >= c.lo && idx <= c.hi);
    if (pos < 0) throw new RangeError(`index ${idx} is not covered by the tree`);
    steps += pos + 1;
    presses += 1;
    node = node.children[pos];
  }
  return { steps, presses };
}
