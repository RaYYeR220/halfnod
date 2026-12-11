import { describe, expect, it } from 'vitest';
import type { El, LlmRequest, Transport } from '../src/index';
import { blendProbs, buildPrompt, llmRank, parseRanking } from '../src/index';

function el(id: string, tag: string, text: string, x: number, y: number, extra: Partial<El> = {}): El {
  return { id, tag, text, bbox: [x, y, 100, 30], clickable: true, ...extra };
}

const els: El[] = [
  el('search', 'button', 'Search', 400, 100),
  el('from', 'input', '', 0, 100, { placeholder: 'Flying from', inputType: 'text', role: 'combobox' }),
  el('logo', 'a', 'Home', 0, 0),
];

function fake(text: string, seen?: LlmRequest[]): Transport {
  return async (req) => {
    seen?.push(req);
    return { text, ms: 12, usd: 0.001 };
  };
}

function failing(name: string): Transport {
  return async () => {
    const e = new Error('boom');
    e.name = name;
    throw e;
  };
}

const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);

describe('buildPrompt', () => {
  it('lists candidates as idx|tag|text|attributes|y lines with the goal and history', () => {
    const req = buildPrompt('Fly from Boston', ['[link]  Flights -> CLICK'], [
      { idx: 2, el: els[2] },
      { idx: 1, el: els[1] },
    ]);
    expect(req.system).toMatch(/JSON/);
    expect(req.user).toContain('Goal: Fly from Boston');
    expect(req.user).toContain('1. [link]  Flights -> CLICK');
    expect(req.user).toContain('2|a|Home||y=0');
    expect(req.user).toContain('1|input||role=combobox placeholder=Flying from type=text|y=100');
    expect(req.user.indexOf('2|a|Home')).toBeLessThan(req.user.indexOf('1|input'));
  });

  it('says the goal is unknown in goal-free mode and has no history line items', () => {
    const req = buildPrompt(null, [], [{ idx: 0, el: els[0] }]);
    expect(req.user).toContain('Goal: unknown');
    expect(req.user).toContain('Previous actions: none');
  });

  it('clips text to 60 characters and strips separators', () => {
    const long = el('x', 'a', `${'word '.repeat(30)}|tail\nnext`, 0, 0);
    const line = buildPrompt(null, [], [{ idx: 7, el: long }]).user.split('\n').find((l) => l.startsWith('7|'))!;
    const text = line.split('|')[2];
    expect(text.length).toBeLessThanOrEqual(60);
    expect(line.split('|')).toHaveLength(5);
  });
});

describe('parseRanking', () => {
  it('reads a clean JSON reply', () => {
    const r = parseRanking(
      '{"ranking":[1,0],"probs":[0.7,0.2],"values":{"1":["Boston","Boston, MA"]},"macros":[{"label":"Type Boston and search","actions":[{"idx":1,"op":"TYPE","value":"Boston"},{"idx":0,"op":"CLICK"}]}]}',
      3,
    );
    expect(r.status).toBe('ok');
    expect(r.order).toEqual([1, 0]);
    expect(r.probs).toEqual([0.7, 0.2]);
    expect(r.values).toEqual({ 1: ['Boston', 'Boston, MA'] });
    expect(r.macros).toEqual([
      { label: 'Type Boston and search', actions: [{ idx: 1, op: 'TYPE', value: 'Boston' }, { idx: 0, op: 'CLICK' }] },
    ]);
  });

  it('tolerates fences, prose and reasoning blocks', () => {
    const text = '<think>the user wants {flights}</think>Sure! Here it is:\n```json\n{"ranking":["2"],"probs":[0.9]}\n```\nDone.';
    const r = parseRanking(text, 3);
    expect(r.status).toBe('ok');
    expect(r.order).toEqual([2]);
    expect(r.probs).toEqual([0.9]);
  });

  it('drops unknown indices with their probabilities, values and macro actions', () => {
    const r = parseRanking(
      '{"ranking":[9,1,-1,1,0],"probs":[0.5,0.3,0.1,0.05,0.05],"values":{"9":["x"],"0":["ok"]},"macros":[{"label":"m","actions":[{"idx":9,"op":"CLICK"}]},{"label":"n","actions":[{"idx":0,"op":"HOVER"},{"idx":1,"op":"click"}]}]}',
      3,
      new Set([0, 1]),
    );
    expect(r.status).toBe('ok');
    expect(r.order).toEqual([1, 0]);
    expect(r.probs).toEqual([0.3, 0.05]);
    expect(r.values).toEqual({ 0: ['ok'] });
    expect(r.macros).toEqual([{ label: 'n', actions: [{ idx: 1, op: 'CLICK' }] }]);
  });

  it('reports malformed output when nothing usable is there', () => {
    for (const text of ['I think the search button.', '{"ranking":[]}', '{"ranking":[42]}', '{"ranking": "1"}', '']) {
      const r = parseRanking(text, 3);
      expect(r.status).toBe('malformed');
      expect(r.order).toEqual([]);
    }
  });

  it('recovers a ranking array from broken JSON', () => {
    const r = parseRanking('{"ranking":[2,1],"probs":[0.6,0.3],"values":{"2":["a"', 3);
    expect(r.status).toBe('ok');
    expect(r.order).toEqual([2, 1]);
  });

  it('fills in decreasing probabilities when they are missing or unusable', () => {
    const r = parseRanking('{"ranking":[2,0,1],"probs":[0.5]}', 3);
    expect(r.order).toEqual([2, 0, 1]);
    expect(r.probs[0]).toBeGreaterThan(r.probs[1]);
    expect(r.probs[1]).toBeGreaterThan(r.probs[2]);
    expect(sum(r.probs)).toBeLessThanOrEqual(1);
  });

  it('keeps at most 10 ranked elements', () => {
    const ranking = Array.from({ length: 15 }, (_, i) => i);
    expect(parseRanking(JSON.stringify({ ranking }), 20).order).toHaveLength(10);
  });
});

describe('blendProbs', () => {
  it('mixes the model distribution with leftover mass spread by the base', () => {
    const p = blendProbs([0.5, 0.3, 0.2], { order: [2], probs: [0.8] }, 0.6);
    expect(p[0]).toBeCloseTo(0.4 * 0.5 + 0.6 * 0.125, 12);
    expect(p[1]).toBeCloseTo(0.4 * 0.3 + 0.6 * 0.075, 12);
    expect(p[2]).toBeCloseTo(0.4 * 0.2 + 0.6 * 0.8, 12);
    expect(sum(p)).toBeCloseTo(1, 12);
  });

  it('renormalises model probabilities that sum above 1', () => {
    const p = blendProbs([0.25, 0.25, 0.5], { order: [0, 1], probs: [0.9, 0.9] }, 1);
    expect(p).toEqual([0.5, 0.5, 0]);
  });
});

describe('llmRank', () => {
  const base = [0.2, 0.5, 0.3];
  const step = { els, prev: [] };

  it('returns the base probabilities untouched on malformed output', async () => {
    const out = await llmRank('goal', step, base, fake('no idea'));
    expect(out.llm.status).toBe('malformed');
    expect(out.probs).toBe(base);
  });

  it('records timeouts and transport errors and falls back to the base', async () => {
    const t = await llmRank('goal', step, base, failing('TimeoutError'));
    expect(t.llm.status).toBe('timeout');
    expect(t.probs).toBe(base);
    const e = await llmRank('goal', step, base, failing('Error'));
    expect(e.llm.status).toBe('error');
    expect(e.probs).toBe(base);
  });

  it('blends with weight 0.6 given a goal and 0.35 without, summing to 1', async () => {
    const reply = '{"ranking":[0],"probs":[1]}';
    const withGoal = await llmRank('Search', step, base, fake(reply));
    const noGoal = await llmRank(null, step, base, fake(reply));
    expect(withGoal.llm.status).toBe('ok');
    expect(sum(withGoal.probs)).toBeCloseTo(1, 12);
    expect(sum(noGoal.probs)).toBeCloseTo(1, 12);
    expect(withGoal.probs[0]).toBeCloseTo(0.4 * 0.2 + 0.6, 12);
    expect(noGoal.probs[0]).toBeCloseTo(0.65 * 0.2 + 0.35, 12);
    expect(withGoal.ms).toBe(12);
    expect(withGoal.usd).toBe(0.001);
  });

  it('prompts with the top-k by base probability in reading order and ignores indices outside it', async () => {
    const seen: LlmRequest[] = [];
    const out = await llmRank('Search', step, base, fake('{"ranking":[0,1],"probs":[0.6,0.3]}', seen), 2);
    const lines = seen[0].user.split('\n').filter((l) => /^\d+\|/.test(l));
    expect(lines.map((l) => l.split('|')[0])).toEqual(['2', '1']);
    expect(out.llm.order).toEqual([1]);
    expect(sum(out.probs)).toBeCloseTo(1, 12);
  });

  it('does not call the model for an empty page', async () => {
    const seen: LlmRequest[] = [];
    const out = await llmRank('x', { els: [], prev: [] }, [], fake('{}', seen));
    expect(seen).toHaveLength(0);
    expect(out.probs).toEqual([]);
  });
});
