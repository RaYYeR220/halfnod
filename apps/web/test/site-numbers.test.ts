import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import hero from '../src/data/hero-task.json';
import saved from '../src/data/site-numbers.json';
import { minSec, one, percent, secs, times, usd, whole } from '../src/lib/site/format';
import { buildSiteNumbers, type Inputs } from '../src/lib/site/numbers';

const repo = (file: string): unknown => JSON.parse(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'));

const inputs = (): Inputs => ({
  website: repo('bench/results/v2/test_website.json'),
  task: repo('bench/results/v2/test_task.json'),
  playground: repo('bench/results/v2/playground_tasks.json'),
  pilot: repo('bench/results/pilot.json'),
  live: repo('field/live-bench.json'),
  fieldFiles: [],
  hero,
});

describe('site numbers', () => {
  const n = buildSiteNumbers(inputs());

  it('is what the saved file holds, field sessions aside', () => {
    expect({ ...saved, field: null, phone: null }).toEqual({ ...JSON.parse(JSON.stringify(n)), field: null, phone: null });
  });

  it('keeps ratios, shares and totals true to their parts', () => {
    const { rowcol, spoken, typed } = n.benchmark.methods;
    expect(spoken.timesFewer).toBeCloseTo(rowcol.mean / spoken.mean, 3);
    expect(typed.timesFewer).toBeLessThan(1);
    expect(typed.mean - spoken.mean).toBeCloseTo(n.benchmark.goal.typedSteps - n.benchmark.goal.spokenSteps, 1);
    for (const m of Object.values(n.benchmark.methods)) {
      expect(m.parts.goal + m.parts.click + m.parts.type + m.parts.select).toBeCloseTo(m.mean, 1);
    }
    expect(n.benchmark.unreachable.share).toBeCloseTo(n.benchmark.unreachable.steps / n.benchmark.steps, 4);
    expect(n.live.both.timesFewer).toBeCloseTo(n.live.both.rowcol.steps / n.live.both.halfnod.steps, 3);
    expect(n.pilot.models.map((m) => m.id)).toContain(n.pilot.chosen);
  });

  it('the hero replay adds up to the measured steps of its task', () => {
    const sum = (f: (s: (typeof hero.steps)[number]) => number) => hero.steps.reduce((a, s) => a + f(s), 0);
    expect(sum((s) => s.rowcol)).toBe(n.hero.rowcol);
    expect(hero.dictation + sum((s) => s.reg.say.steps)).toBe(n.hero.spoken);
    expect(sum((s) => s.reg.full.steps)).toBe(n.hero.full);
  });

  it('stops instead of rendering a gap', () => {
    const bad = inputs();
    (bad.website as { methods: Record<string, unknown> }).methods.rowcol = {};
    expect(() => buildSiteNumbers(bad)).toThrow(/rowcol.*not found/);
    const moved = inputs();
    moved.hero = { ...hero, totals: { ...hero.totals, say: 31 } };
    expect(() => buildSiteNumbers(moved)).toThrow(/no longer matches/);
  });
});

describe('number formats', () => {
  it('writes numbers the way the pages show them', () => {
    expect(whole(1019)).toBe('1,019');
    expect(one(4.0659)).toBe('4.1');
    expect(times(2.3584)).toBe('2.4×');
    expect(percent(0.2512)).toBe('25%');
    expect(secs(1151.49)).toBe('1.2');
    expect(minSec(186.3)).toBe('3 min 06 s');
    expect(usd(0.0066)).toBe('$0.0066');
  });
});
