import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { keyboardCost, rowColCost, type El, type LlmRequest, type Transport } from '@halfnod/engine';
import { summarize } from '../src/aggregate';
import { loadSteps } from '../src/data';
import { pickGoal, parseGoals, tokenJaccard } from '../src/goals';
import { METHODS, evaluateSplit } from '../src/harness';
import {
  buildDeck,
  candidates,
  goalValueChips,
  halfnodDeckOutcome,
  macroCovers,
  reachability,
  readingIndices,
  selectOptionCost,
  total,
  unreachableParts,
  type BenchStep,
  type GoldStep,
} from '../src/methods';
import { inlineTrees } from '../src/trees';

const dir = mkdtempSync(join(tmpdir(), 'bench-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const el = (id: string, tag: string, text: string, bbox: [number, number, number, number], extra: Partial<El> = {}): El => ({
  id,
  tag,
  text,
  bbox,
  clickable: true,
  ...extra,
});

// One row of three items at the top, one more row below; the search box is idx 1, Go is idx 2.
const page: El[] = [
  el('h', 'a', 'Home', [0, 0, 100, 20]),
  el('s', 'input', '', [200, 0, 300, 30], { placeholder: 'Search', inputType: 'text' }),
  el('g', 'button', 'Go', [520, 0, 40, 30]),
  el('x', 'a', 'Sale', [0, 100, 100, 20]),
  el('d', 'div', 'Banner', [0, 200, 400, 50], { clickable: false }),
];

const TASK = 'Search for "red dress" on the shop';
const base = { taskId: 't1', nSteps: 2, website: 'shop.example', domain: 'Shopping', task: TASK, els: page };
const steps: BenchStep[] = [
  { ...base, actionUid: 'a0', step: 0, op: 'TYPE', value: 'red dress', target: ['s'], prev: [] },
  { ...base, actionUid: 'a1', step: 1, op: 'CLICK', value: '', target: ['g'], prev: ['[textbox]  Search -> TYPE: red dress'] },
];

/** Deterministic stand-in for the model: goals for the goal prompt, fixed rankings otherwise. */
const fake: Transport = async (req: LlmRequest) => {
  if (req.system.includes('have not said what they want')) {
    return { text: JSON.stringify({ goals: ['Browse the sale', 'Search for a dress', 'Go home'] }), ms: 5, usd: 0.0001 };
  }
  const goal = /^Goal: (.*)$/m.exec(req.user)?.[1] ?? 'unknown';
  const first = !req.user.includes('Previous actions:\n1.');
  if (goal === 'unknown') return { text: JSON.stringify({ ranking: [3, 0], probs: [0.5, 0.2] }), ms: 5, usd: 0.0001 };
  if (first) {
    return {
      text: JSON.stringify({
        ranking: [1, 2],
        probs: [0.7, 0.2],
        values: { '1': ['red dress', 'dress'] },
        macros: [{ label: 'Search red dress', actions: [{ idx: 1, op: 'TYPE', value: 'red dress' }, { idx: 2, op: 'CLICK' }] }],
      }),
      ms: 5,
      usd: 0.0001,
    };
  }
  return { text: JSON.stringify({ ranking: [2], probs: [0.9] }), ms: 5, usd: 0.0001 };
};

const mindact = { t1_a0: { s: 0.9, g: 0.5, h: 0.1, x: 0.1 }, t1_a1: { g: 0.9, s: 0.2, h: 0.1, x: 0.1 } };

async function synthetic(): Promise<BenchStep[]> {
  const file = join(dir, 'synthetic.jsonl.gz');
  writeFileSync(file, gzipSync(`${steps.map((s) => JSON.stringify(s)).join('\n')}\n`));
  return (await loadSteps(file)) as BenchStep[];
}

describe('evaluateSplit on a 2-step synthetic task', () => {
  it('produces deterministic aggregates', async () => {
    const loaded = await synthetic();
    const run = async () => summarize(await evaluateSplit(loaded, { transport: fake, mindact, trees: inlineTrees() }));
    const a = await run();
    const b = await run();
    expect(b).toEqual(a);

    const kbd = keyboardCost('red dress');
    // linear: search box is 2nd in reading order, Go 3rd.
    expect(a.methods.linear.perTask.all.mean).toBe(2 + kbd.steps + 3);
    // row-column: row 1 then column 2 / column 3.
    expect(a.methods.rowcol.perTask.all.mean).toBe(1 + 2 + kbd.steps + (1 + 3));
    // fullgoal deck: [Type "red dress" into Search, macro, Click "Go"]; the macro (position 2) completes both steps.
    expect(a.methods.halfnod_deck_fullgoal.perTask.all.mean).toBe(2);
    expect(a.methods.halfnod_deck_fullgoal.deck?.macroCoveredSteps).toBe(1);
    // pickgoal: "Search for a dress" is the closest suggestion (position 2) and is charged once.
    expect(a.pickgoal.meanPosition).toBe(2);
    expect(a.counts).toMatchObject({ tasks: 1, steps: 2, reachable: 2 });
    expect(a.llm.fullgoal).toMatchObject({ calls: 2, parseOkRate: 1 });
    expect(a).toMatchSnapshot();
  });

  it('flags an unreachable step and charges every method the same', async () => {
    const odd: BenchStep[] = [
      { ...steps[0], taskId: 't2', actionUid: 'b0', target: ['d'], op: 'CLICK', value: '' },
      { ...steps[1], taskId: 't2', actionUid: 'b1', target: [] },
    ];
    const ev = await evaluateSplit(odd, { transport: fake, mindact: {}, trees: inlineTrees() });
    expect(ev.steps.map((s) => s.unreachable)).toEqual(['outside_filter', 'empty_target']);
    for (const rec of ev.steps) {
      const c = rec.costs.linear;
      for (const m of METHODS) expect(rec.costs[m]).toEqual(c);
    }
    // Full scan of page 0 in row-column order: the last candidate is "Sale" (row 2, column 1).
    const cands = candidates(page);
    expect(total(unreachableParts(odd[0], cands))).toEqual(rowColCost(cands, 'x'));
    expect(ev.steps[0].costs.rowcol.steps).toBe(2 + 1);
    const s = summarize(ev);
    expect(s.counts.unreachable).toMatchObject({ total: 2, byReason: { outside_filter: 1, empty_target: 1 } });
  });
});

describe('deck outcome', () => {
  const cands = candidates(page);
  const reach = reachability(steps[0], cands);
  const gold: GoldStep[] = steps.map((s) => ({ op: s.op, value: s.value, cands, reach: reachability(s, cands) }));
  const inp = {
    op: 'TYPE' as const,
    value: 'Red  Dress ',
    cands,
    reach,
    order: readingIndices(cands),
    probs: [0.3, 0.3, 0.2, 0.2],
    llm: { values: { 1: ['red dress'] } as Record<number, string[]>, macros: [] },
    goal: TASK,
    vocab: ['red', 'dress'],
  };

  it('charges only the position of a card that carries the exact value', async () => {
    const deck = buildDeck(cands, [0.4, 0.3, 0.2, 0.1], inp.llm);
    expect(deck.map((c) => c.idx)).toEqual([0, 1, 2]);
    expect(deck[1]).toMatchObject({ op: 'TYPE', value: 'red dress' });
    const out = await halfnodDeckOutcome(inp, deck, gold, 0, inlineTrees());
    expect(out).toMatchObject({ deckPos: 2, via: 'value-card' });
    expect(total(out.parts)).toEqual({ steps: 2, presses: 1 });
  });

  it('does not use a card with a wrong value and falls back past "Something else"', async () => {
    const deck = buildDeck(cands, [0.4, 0.3, 0.2, 0.1], { values: { 1: ['blue dress'] }, macros: [] });
    const out = await halfnodDeckOutcome({ ...inp, llm: { values: { 1: ['blue dress'] }, macros: [] } }, deck, gold, 0, inlineTrees());
    expect(out.via).toBe('fallback');
    expect(total(out.parts).steps).toBeGreaterThan(deck.length + 1);
  });

  it('matches macros only when every action reproduces the next gold steps', () => {
    const ok = [
      { idx: 1, op: 'TYPE' as const, value: 'RED dress' },
      { idx: 2, op: 'CLICK' as const },
    ];
    expect(macroCovers(ok, cands, gold, 0)).toBe(2);
    expect(macroCovers([ok[0], { idx: 0, op: 'CLICK' }], cands, gold, 0)).toBe(0);
    expect(macroCovers([{ ...ok[0], value: 'dress' }, ok[1]], cands, gold, 0)).toBe(0);
  });
});

describe('entry helpers', () => {
  it('estimates the option position from the select text', () => {
    expect(selectOptionCost('10 miles 20 miles 30 miles 40 miles 50 miles', '50 miles')).toEqual({ steps: 5, presses: 1 });
    expect(selectOptionCost('Month January February March', 'January')).toEqual({ steps: 2, presses: 1 });
    expect(selectOptionCost('AM PM', 'noon')).toEqual({ steps: 3, presses: 1 });
  });

  it('finds value-like substrings of the goal', () => {
    expect(goalValueChips('Find a private room in New York for 1 April for 2 adults')).toEqual(['New York', '1 April', '1', 'April', '2']);
    expect(goalValueChips('Check the status of train S92. The email is x')).toEqual(['S92']);
    expect(goalValueChips('Search for "red dress"')).toEqual(['red dress']);
    expect(goalValueChips(null)).toEqual([]);
  });

  it('picks the suggestion closest to the task', () => {
    expect(tokenJaccard('Search for shoes', 'search shoe')).toBe(1);
    expect(tokenJaccard('Go home', 'search shoe')).toBe(0);
    expect(pickGoal(['Go home', 'Search for a dress'], TASK)).toMatchObject({ position: 2, goal: 'Search for a dress' });
    expect(parseGoals('noise {"goals":["a","a"," b "]}')).toEqual({ goals: ['a', 'b'], status: 'ok' });
    expect(parseGoals('nothing').status).toBe('malformed');
  });
});
