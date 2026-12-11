import { describe, expect, it } from 'vitest';
import type { El, LinearWeights } from '../src/index';
import {
  DEFAULT_WEIGHTS,
  FEATURE_NAMES,
  GOAL_WEIGHTS,
  NOGOAL_WEIGHTS,
  candidateStep,
  featureProbs,
  featurize,
  inFilter,
  linearProbs,
  tokens,
} from '../src/index';

function el(id: string, tag: string, text: string, y: number, extra: Partial<El> = {}): El {
  return { id, tag, text, bbox: [100, y, 120, 30], clickable: true, ...extra };
}

const col = (name: string) => FEATURE_NAMES.indexOf(name);

const page: El[] = [
  el('logo', 'a', 'Home', 10),
  el('from', 'input', '', 200, { placeholder: 'Flying from', inputType: 'text', role: 'combobox' }),
  el('cars', 'a', 'Car rentals', 60),
  el('flights', 'a', 'Flights', 60, { bbox: [300, 60, 80, 30] }),
  el('deals', 'button', 'See all deals', 1500),
];

describe('inFilter', () => {
  it('keeps interactive tags, interactive role tokens and clickable elements', () => {
    expect(inFilter(el('a', 'A', 'x', 0, { clickable: false }))).toBe(true);
    expect(inFilter(el('l', 'label', 'x', 0, { clickable: false }))).toBe(true);
    expect(inFilter(el('s', 'summary', 'x', 0, { clickable: false }))).toBe(true);
    expect(inFilter(el('d', 'div', 'x', 0, { clickable: false, role: 'presentation Button' }))).toBe(true);
    expect(inFilter(el('c', 'span', 'x', 0, { clickable: true }))).toBe(true);
  });

  it('drops non-interactive elements', () => {
    expect(inFilter(el('d', 'div', 'x', 0, { clickable: false }))).toBe(false);
    expect(inFilter(el('p', 'span', 'x', 0, { clickable: false, role: 'presentation' }))).toBe(false);
    expect(inFilter(el('i', 'li', 'x', 0, { clickable: false, role: 'buttons' }))).toBe(false);
  });

  it('restricts a step to candidates without touching the other fields', () => {
    const step = { els: [el('d', 'div', 'x', 0, { clickable: false }), el('b', 'button', 'Go', 0)], prev: ['p'] };
    const c = candidateStep(step);
    expect(c.els.map((e) => e.id)).toEqual(['b']);
    expect(c.prev).toBe(step.prev);
    expect(step.els).toHaveLength(2);
  });
});

describe('tokens', () => {
  it('lowercases, drops stopwords and strips plurals', () => {
    expect(tokens('Find the cheapest Flights to New York')).toEqual(['find', 'cheapest', 'flight', 'to', 'new', 'york']);
  });

  it('keeps single digits and drops single letters', () => {
    expect(tokens('a 2 b')).toEqual(['2']);
  });

  it('folds ordinals and month names so dates match calendar cells', () => {
    expect(tokens('April 12th, March 3rd')).toEqual(['apr', '12', 'mar', '3']);
    expect(tokens('12 Apr')).toEqual(['12', 'apr']);
    expect(tokens('constructor toString')).toEqual(['constructor', 'tostring']);
  });
});

describe('featurize', () => {
  it('returns one finite row of FEATURE_NAMES.length columns per element', () => {
    const rows = featurize({ els: page, prev: [] }, 'Book flights from Boston');
    expect(rows).toHaveLength(page.length);
    for (const row of rows) {
      expect(row).toHaveLength(FEATURE_NAMES.length);
      for (const v of row) expect(Number.isFinite(v)).toBe(true);
    }
  });

  it('sets exactly one tag one-hot per element', () => {
    const tagCols = FEATURE_NAMES.filter((n) => n.startsWith('tag_')).map(col);
    const rows = featurize({ els: [...page, el('x', 'span', 'x', 0)], prev: [] }, null);
    for (const row of rows) expect(tagCols.reduce((s, c) => s + row[c], 0)).toBe(1);
    expect(rows[5][col('tag_other')]).toBe(1);
    expect(rows[1][col('tag_input')]).toBe(1);
  });

  it('scores the goal-matching element higher on BM25 and overlap', () => {
    const rows = featurize({ els: page, prev: [] }, 'Search for flights from Boston to Paris');
    const bm = col('goal_bm25');
    expect(rows[3][bm]).toBeGreaterThan(0);
    expect(rows[3][bm]).toBeGreaterThan(rows[2][bm]);
    expect(rows[3][bm]).toBeGreaterThan(rows[0][bm]);
    expect(rows[3][col('goal_bm25_rel')]).toBe(1);
    expect(rows[3][col('goal_overlap')]).toBe(1);
    expect(rows[1][col('goal_bm25')]).toBeGreaterThan(0);
  });

  it('zeroes every goal feature when the goal is null', () => {
    const rows = featurize({ els: page, prev: [] }, null);
    for (const name of ['goal_bm25', 'goal_bm25_rel', 'goal_overlap', 'input_goal_value']) {
      for (const row of rows) expect(row[col(name)]).toBe(0);
    }
  });

  it('flags text inputs when the goal carries a value', () => {
    const withValue = featurize({ els: page, prev: [] }, 'Find flights to Paris on 12 May');
    const plain = featurize({ els: page, prev: [] }, 'find cheap flights');
    expect(withValue[1][col('input_goal_value')]).toBe(1);
    expect(withValue[3][col('input_goal_value')]).toBe(0);
    expect(plain[1][col('input_goal_value')]).toBe(0);
  });

  it('marks elements already used in previous actions and options matching the last typed value', () => {
    const els = [el('from', 'input', '', 200, { label: 'Flying from' }), el('opt', 'li', 'New York, NY (JFK)', 240), el('opt2', 'li', 'Newark', 270)];
    const prev = ['[link]  Flights -> CLICK', '[combobox]  Flying from -> TYPE: new york'];
    const rows = featurize({ els, prev }, null);
    expect(rows[0][col('prev_used')]).toBe(1);
    expect(rows[1][col('prev_used')]).toBe(0);
    expect(rows[1][col('prev_value_match')]).toBe(1);
    expect(rows[2][col('prev_value_match')]).toBe(0);
  });

  it('weights goal words the history has not used yet', () => {
    const els = [el('from', 'input', '', 200, { label: 'From' }), el('to', 'input', '', 240, { label: 'To city' }), el('paris', 'li', 'Paris', 300)];
    const rows = featurize({ els, prev: ['[textbox]  From -> TYPE: Boston'] }, 'Flights from Boston to Paris');
    const fresh = col('goal_fresh_bm25_rel');
    expect(rows[2][fresh]).toBe(1);
    expect(rows[0][fresh]).toBe(0);
  });

  it('marks elements near the last action and submit controls after typing', () => {
    const els = [
      el('q', 'input', '', 100, { label: 'Search products' }),
      el('go', 'button', 'Search', 100, { bbox: [240, 100, 60, 30] }),
      el('foot', 'a', 'About', 2000),
    ];
    const rows = featurize({ els, prev: ['[textbox]  Search products -> TYPE: red shoes'] }, null);
    expect(rows[1][col('near_last')]).toBeGreaterThan(0.5);
    expect(rows[2][col('near_last')]).toBeLessThan(0.01);
    expect(rows[1][col('after_entry_submit')]).toBe(1);
    expect(rows[2][col('after_entry_submit')]).toBe(0);
    expect(rows[1][col('action_word')]).toBe(1);
    expect(rows[2][col('first_step_top')]).toBe(0);
    const first = featurize({ els, prev: [] }, null);
    expect(first[0][col('first_step_top')]).toBe(1);
    expect(first[2][col('first_step_top')]).toBe(0);
    expect(first[1][col('near_last')]).toBe(0);
  });

  it('encodes viewport position and reading-order rank', () => {
    const rows = featurize({ els: page, prev: [] }, null);
    expect(rows[4][col('first_viewport')]).toBe(0);
    expect(rows[0][col('first_viewport')]).toBe(1);
    expect(rows[0][col('order_rank')]).toBe(0);
    expect(rows[4][col('order_rank')]).toBeCloseTo(4 / 5);
    expect(rows[4][col('y_rel')]).toBeCloseTo(1500 / 1080);
  });

  it('handles an empty page', () => {
    expect(featurize({ els: [], prev: [] }, 'anything')).toEqual([]);
  });
});

describe('linearProbs', () => {
  const weights: LinearWeights = { names: ['a', 'b'], w: [1, -1], b: 0.5 };

  it('is a softmax over elements that sums to 1', () => {
    const p = linearProbs([[0, 0], [1, 0], [0, 1]], weights);
    expect(p.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 12);
    expect(p[1]).toBeGreaterThan(p[0]);
    expect(p[0]).toBeGreaterThan(p[2]);
    expect(p[1] / p[0]).toBeCloseTo(Math.E, 10);
  });

  it('stays finite for very large scores', () => {
    const p = linearProbs([[1000, 0], [999, 0]], weights);
    expect(p.every(Number.isFinite)).toBe(true);
    expect(p.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 12);
  });

  it('returns an empty array for no elements and rejects mismatched widths', () => {
    expect(linearProbs([], weights)).toEqual([]);
    expect(() => linearProbs([[1, 2, 3]], weights)).toThrow(RangeError);
  });
});

describe('featureProbs with the default weights', () => {
  it('has weights for exactly the feature names', () => {
    for (const weights of [DEFAULT_WEIGHTS, GOAL_WEIGHTS, NOGOAL_WEIGHTS]) {
      expect(weights.names).toEqual([...FEATURE_NAMES]);
      expect(weights.w).toHaveLength(FEATURE_NAMES.length);
      expect(weights.w.every(Number.isFinite)).toBe(true);
    }
  });

  it('fitted goal-free weights ignore the goal features', () => {
    for (const name of ['goal_bm25', 'goal_bm25_rel', 'goal_overlap', 'goal_fresh_bm25_rel', 'input_goal_value']) {
      expect(NOGOAL_WEIGHTS.w[FEATURE_NAMES.indexOf(name)]).toBe(0);
    }
  });

  it('puts the goal-matching link first', () => {
    const p = featureProbs({ els: page, prev: [] }, 'Search for flights from Boston to Paris', DEFAULT_WEIGHTS);
    expect(p.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 12);
    const best = p.indexOf(Math.max(...p));
    expect(page[best].id).toBe('flights');
  });

  it('aligns weights by name when their order differs', () => {
    const reversed: LinearWeights = {
      names: [...DEFAULT_WEIGHTS.names].reverse(),
      w: [...DEFAULT_WEIGHTS.w].reverse(),
      b: 0,
    };
    const a = featureProbs({ els: page, prev: [] }, 'flights', DEFAULT_WEIGHTS);
    const b = featureProbs({ els: page, prev: [] }, 'flights', reversed);
    for (let i = 0; i < a.length; i++) expect(b[i]).toBeCloseTo(a[i], 12);
  });
});
