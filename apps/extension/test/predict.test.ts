import { describe, expect, it } from 'vitest';
import type { El, LlmRanking } from '@halfnod/engine';
import { blend, localPredict, rankBody, readRanking, remotePredict } from '../src/shared/predict';

function el(id: string, tag: string, text: string, y: number, extra: Partial<El> = {}): El {
  return { id, tag, text, bbox: [10, y, 120, 30], clickable: true, ...extra };
}

const shop: El[] = [
  el('e0', 'a', 'Home', 10),
  el('e1', 'input', 'Search products', 10, { inputType: 'search', placeholder: 'Search products', name: 'q' }),
  el('e2', 'button', 'Add to cart', 400),
  el('e3', 'a', 'Privacy policy', 2000, { href: 'https://shop.example/privacy' }),
  el('e4', 'div', 'Decoration', 50, { clickable: false }),
];

describe('localPredict', () => {
  it('gives a distribution over the filtered elements only', () => {
    const { probs } = localPredict({ els: shop }, null, []);
    expect(probs).toHaveLength(shop.length);
    expect(probs[4]).toBe(0);
    expect(probs.reduce((s, p) => s + p, 0)).toBeCloseTo(1, 9);
  });

  it('puts the element matching the goal first', () => {
    const { probs } = localPredict({ els: shop }, 'add this to my cart', []);
    const best = probs.indexOf(Math.max(...probs));
    expect(shop[best].text).toBe('Add to cart');
  });

  it('handles an empty page', () => {
    expect(localPredict({ els: [] }, null, []).probs).toEqual([]);
  });
});

describe('rankBody', () => {
  it('sends the top elements by local probability, compact and without links', () => {
    const long = 'x'.repeat(100);
    const els = [...shop, el('e5', 'button', long, 60)];
    const probs = [0.1, 0.2, 0.4, 0.05, 0, 0.25];
    const body = rankBody({ els }, probs, 'buy', ['[a]  Home -> CLICK'], 'shop.example', 3);
    expect(body.cands.map((c) => c.idx).sort()).toEqual([1, 2, 5]);
    expect(body.host).toBe('shop.example');
    expect(body.goal).toBe('buy');
    for (const { el: sent } of body.cands) {
      expect(sent.text.length).toBeLessThanOrEqual(60);
      expect(sent.href).toBeUndefined();
    }
  });

  it('never sends elements the filter dropped or that have zero probability', () => {
    const body = rankBody({ els: shop }, [0.5, 0.5, 0, 0, 0], null, [], 'shop.example');
    expect(body.cands.map((c) => c.idx).sort()).toEqual([0, 1]);
  });
});

describe('readRanking', () => {
  it('keeps only indices that were sent', () => {
    const r = readRanking({ order: [2, 9, 1], probs: [0.6, 0.2, 0.1], values: { '1': ['red dress'], '9': ['x'] }, macros: [], status: 'ok' }, [1, 2]);
    expect(r?.order).toEqual([2, 1]);
    expect(r?.values).toEqual({ 1: ['red dress'] });
  });

  it('rejects replies that are not usable rankings', () => {
    expect(readRanking({ order: [], probs: [], values: {}, macros: [], status: 'malformed' }, [1])).toBeNull();
    expect(readRanking('nonsense', [1])).toBeNull();
    expect(readRanking({ order: [7], probs: [1], status: 'ok' }, [1])).toBeNull();
  });
});

describe('remotePredict', () => {
  const body = rankBody({ els: shop }, [0.2, 0.2, 0.2, 0.2, 0], null, [], 'shop.example');
  const ranking: LlmRanking = { order: [2], probs: [0.9], values: {}, macros: [], status: 'ok' };

  it('returns the ranking the background got', async () => {
    const r = await remotePredict(body, async () => ({ ok: true, ranking, ms: 120 }));
    expect(r?.order).toEqual([2]);
  });

  it('returns null on budget, errors and silence', async () => {
    expect(await remotePredict(body, async () => ({ ok: false, reason: 'budget' }))).toBeNull();
    expect(await remotePredict(body, async () => null)).toBeNull();
    expect(
      await remotePredict(body, async () => {
        throw new Error('gone');
      }),
    ).toBeNull();
  });
});

describe('blend', () => {
  it('returns local probabilities without a ranking and mixes one in when given', () => {
    const local = [0.5, 0.3, 0.2];
    expect(blend(local, null, null)).toEqual(local);
    const mixed = blend(local, { order: [2], probs: [0.9], values: {}, macros: [], status: 'ok' }, 'goal');
    expect(mixed[2]).toBeGreaterThan(mixed[0]);
    expect(mixed.reduce((s, p) => s + p, 0)).toBeCloseTo(1, 9);
  });
});
