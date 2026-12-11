import { describe, expect, it } from 'vitest';
import type { El, TreeNode } from '../src/index';
import { deckCost, linearCost, optimalTree, rowColCost, treeCost } from '../src/index';

function el(id: string, x: number, y: number): El {
  return { id, tag: 'a', text: id, bbox: [x, y, 20, 10], clickable: true };
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const grid2x2 = [el('BR', 200, 100), el('TL', 0, 0), el('BL', 0, 100), el('TR', 200, 0)];

describe('linearCost', () => {
  it('counts positions on the first page', () => {
    const els = [el('a', 0, 0), el('b', 0, 50), el('c', 0, 100)];
    expect(linearCost(els, 'c')).toEqual({ steps: 3, presses: 1 });
    expect(linearCost(els, 'a')).toEqual({ steps: 1, presses: 1 });
  });

  it('adds the earlier pages and their next-page items', () => {
    const els = [el('a', 0, 0), el('b', 0, 50), el('far', 0, 1200)];
    expect(linearCost(els, 'far')).toEqual({ steps: 4, presses: 2 });
  });

  it('still steps through an empty page in between', () => {
    const els = [el('a', 0, 0), el('b', 0, 50), el('far', 0, 2500)];
    // page 0: 2 items + next, page 1: next only, page 2: position 1
    expect(linearCost(els, 'far')).toEqual({ steps: 3 + 1 + 1, presses: 3 });
  });

  it('follows reading order, not DOM order', () => {
    expect(linearCost(grid2x2, 'TR')).toEqual({ steps: 2, presses: 1 });
    expect(linearCost(grid2x2, 'BR')).toEqual({ steps: 4, presses: 1 });
  });

  it('throws for an unknown target', () => {
    expect(() => linearCost(grid2x2, 'nope')).toThrow(RangeError);
  });
});

describe('rowColCost', () => {
  it('scans rows then items for a 2x2 grid', () => {
    expect(rowColCost(grid2x2, 'BR')).toEqual({ steps: 4, presses: 2 });
    expect(rowColCost(grid2x2, 'TL')).toEqual({ steps: 2, presses: 2 });
  });

  it('adds earlier pages as rows plus a next-page row', () => {
    const els = [...grid2x2, el('far', 0, 1200)];
    // page 0: 2 rows + next-page row, then row 1, item 1
    expect(rowColCost(els, 'far')).toEqual({ steps: 3 + 1 + 1, presses: 3 });
  });

  it('throws for an unknown target', () => {
    expect(() => rowColCost(grid2x2, 'nope')).toThrow(RangeError);
  });
});

describe('page advance (targets below the first viewport)', () => {
  const els = [el('a', 0, 0), el('b', 0, 300), el('c', 0, 600), el('deep', 0, 2300)];

  it('baselines pay for every page advance', () => {
    expect(linearCost(els, 'deep')).toEqual({ steps: 4 + 1 + 1, presses: 3 });
    expect(rowColCost(els, 'deep')).toEqual({ steps: 4 + 1 + 2, presses: 4 });
  });

  it('deck cost depends only on deck position', () => {
    const fallback = linearCost(els, 'deep');
    expect(deckCost(['deep', 'a', 'b'], 'deep', fallback)).toEqual({ steps: 1, presses: 1 });
  });
});

function checkTree(root: TreeNode, n: number): void {
  expect(root.lo).toBe(0);
  expect(root.hi).toBe(n - 1);
  const leaves: number[] = [];
  const visit = (node: TreeNode) => {
    if (node.children.length === 0) {
      expect(node.lo).toBe(node.hi);
      leaves.push(node.lo);
      return;
    }
    expect(node.children.length).toBeGreaterThanOrEqual(2);
    let next = node.lo;
    for (const child of node.children) {
      expect(child.lo).toBe(next);
      expect(child.hi).toBeGreaterThanOrEqual(child.lo);
      next = child.hi + 1;
      visit(child);
    }
    expect(next - 1).toBe(node.hi);
  };
  visit(root);
  expect(leaves).toEqual(Array.from({ length: n }, (_, i) => i));
}

function expectedSteps(root: TreeNode, p: number[]): number {
  const total = p.reduce((s, x) => s + x, 0);
  return p.reduce((s, pi, i) => s + pi * treeCost(root, i).steps, 0) / total;
}

// Every node over lo..hi: a leaf, or a group whose children split lo..hi into >= 2 contiguous parts.
function allTrees(lo: number, hi: number): TreeNode[] {
  if (lo === hi) return [{ lo, hi, children: [] }];
  const out: TreeNode[] = [];
  const build = (start: number, acc: TreeNode[]) => {
    if (start > hi) {
      if (acc.length >= 2) out.push({ lo, hi, children: acc });
      return;
    }
    for (let end = start; end <= hi; end++) {
      if (start === lo && end === hi) continue;
      for (const child of allTrees(start, end)) build(end + 1, [...acc, child]);
    }
  };
  build(lo, []);
  return out;
}

describe('optimalTree', () => {
  it('puts a certain first item alone at the front', () => {
    const { cost, root } = optimalTree([1, 0, 0, 0]);
    expect(cost).toBeCloseTo(1, 4);
    expect(treeCost(root, 0)).toEqual({ steps: 1, presses: 1 });
  });

  it('reaches a dominant first item in one step', () => {
    const { root } = optimalTree([0.7, 0.1, 0.1, 0.1]);
    expect(treeCost(root, 0).steps).toBe(1);
  });

  it('handles a single item', () => {
    const { cost, root } = optimalTree([0.3]);
    expect(cost).toBeCloseTo(1, 9);
    checkTree(root, 1);
    expect(treeCost(root, 0)).toEqual({ steps: 1, presses: 1 });
  });

  it('matches brute force over all contiguous trees', () => {
    const rand = mulberry32(42);
    for (let trial = 0; trial < 30; trial++) {
      const n = 1 + Math.floor(rand() * 7);
      const p: number[] = Array.from({ length: n }, () => (rand() < 0.2 ? 0 : rand()));
      if (!p.some((x) => x > 0)) p[0] = 1;
      let best = Infinity;
      for (const tree of allTrees(0, n - 1)) best = Math.min(best, expectedSteps(tree, p));
      const { cost, root } = optimalTree(p);
      checkTree(root, n);
      expect(cost).toBeCloseTo(best, 4);
      expect(expectedSteps(root, p)).toBeCloseTo(best, 4);
    }
  });

  it('returns a finite, valid, deterministic tree for all-zero probabilities', () => {
    const p = new Array<number>(50).fill(0);
    const a = optimalTree(p);
    const b = optimalTree(p);
    expect(Number.isFinite(a.cost)).toBe(true);
    expect(a.cost).toBeGreaterThan(0);
    checkTree(a.root, 50);
    expect(b).toEqual(a);
    for (let i = 0; i < 50; i++) expect(Number.isFinite(treeCost(a.root, i).steps)).toBe(true);
  });

  it('returns a valid tree for many equal probabilities', () => {
    const p = new Array<number>(37).fill(1 / 37);
    const { cost, root } = optimalTree(p);
    checkTree(root, 37);
    expect(cost).toBeCloseTo(expectedSteps(root, p), 6);
    expect(cost).toBeLessThan(37 / 2);
  });

  it('treats negative and NaN inputs as zero', () => {
    const { cost, root } = optimalTree([-1, Number.NaN, 1]);
    expect(Number.isFinite(cost)).toBe(true);
    checkTree(root, 3);
  });

  it('returns an empty root with zero cost for no items', () => {
    const { cost, root } = optimalTree([]);
    expect(cost).toBe(0);
    expect(root.children).toEqual([]);
  });

  it('solves n = 400 in under 2 s', { timeout: 5000 }, () => {
    const rand = mulberry32(7);
    const p = Array.from({ length: 400 }, () => rand());
    const t0 = Date.now();
    const { cost, root } = optimalTree(p);
    const ms = Date.now() - t0;
    expect(ms).toBeLessThan(2000);
    expect(Number.isFinite(cost)).toBe(true);
    checkTree(root, 400);
  });
});

describe('treeCost', () => {
  it('sums 1-based child positions per level and presses once per level', () => {
    const root: TreeNode = {
      lo: 0,
      hi: 3,
      children: [
        { lo: 0, hi: 0, children: [] },
        {
          lo: 1,
          hi: 3,
          children: [
            { lo: 1, hi: 1, children: [] },
            { lo: 2, hi: 2, children: [] },
            { lo: 3, hi: 3, children: [] },
          ],
        },
      ],
    };
    expect(treeCost(root, 0)).toEqual({ steps: 1, presses: 1 });
    expect(treeCost(root, 3)).toEqual({ steps: 2 + 3, presses: 2 });
  });

  it('throws for an index outside the tree', () => {
    const { root } = optimalTree([0.5, 0.5]);
    expect(() => treeCost(root, 2)).toThrow(RangeError);
  });
});

describe('deckCost', () => {
  const fb = { steps: 9, presses: 3 };

  it('costs the deck position when the target is in the deck', () => {
    expect(deckCost(['a', 'b', 'c'], 'b', fb)).toEqual({ steps: 2, presses: 1 });
  });

  it('scans the whole deck and a more item before the fallback', () => {
    expect(deckCost(['a', 'b', 'c'], 'z', fb)).toEqual({ steps: 4 + 9, presses: 1 + 3 });
  });

  it('handles an empty deck', () => {
    expect(deckCost([], 'z', fb)).toEqual({ steps: 1 + 9, presses: 1 + 3 });
  });
});
