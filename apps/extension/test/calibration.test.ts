import { describe, expect, it } from 'vitest';
import {
  CALIBRATION,
  createCalibration,
  describeResult,
  percentile,
  recommendInterval,
  round50,
  summarize,
  type Calibration,
  type Trial,
} from '../src/shared/calibration';

describe('recommendInterval', () => {
  it('adds 250 ms to the 90th percentile and rounds to 50 ms', () => {
    expect(recommendInterval(500)).toBe(750);
    expect(recommendInterval(612)).toBe(850);
    expect(recommendInterval(630)).toBe(900);
    expect(round50(874)).toBe(850);
    expect(round50(875)).toBe(900);
  });

  it('stays within 400–2500 ms', () => {
    expect(recommendInterval(0)).toBe(400);
    expect(recommendInterval(149)).toBe(400);
    expect(recommendInterval(170)).toBe(400);
    expect(recommendInterval(2240)).toBe(2500);
    expect(recommendInterval(9000)).toBe(2500);
  });

  it('uses the nearest-rank percentile', () => {
    expect(percentile([], 0.9)).toBeNull();
    expect(percentile([300, 100, 200], 0.9)).toBe(300);
    expect(percentile(Array.from({ length: 12 }, (_, i) => (i + 1) * 100), 0.9)).toBe(1100);
  });
});

/** Runs a full check on a fake clock; `react(i)` is the press delay after try i's target lights (null = no press). */
function run(react: (i: number) => number | null, opts: { lagMs?: number } = {}): { cal: Calibration; seconds: number } {
  const start = 1000;
  const cal = createCalibration({ start, random: () => 0.5 });
  let now = start;
  let pending: { at: number; t: number; trial: number } | null = null;
  let lastTarget = -1;
  let i = 0;
  for (let guard = 0; guard < 200_000; guard++) {
    const f = cal.tick(now);
    if (f.done) break;
    if (f.trial !== lastTarget) {
      lastTarget = f.trial;
      i = f.trial - 1;
    }
    if (pending && pending.at === Infinity && pending.trial !== f.trial) pending = null;
    if (f.lit === f.target && !pending) {
      const delay = react(i);
      // A press waits for the target to light, i.e. the first frame where lit === target.
      if (delay !== null) pending = { at: now + delay + (opts.lagMs ?? 0), t: now + delay, trial: f.trial };
      else pending = { at: Infinity, t: Infinity, trial: f.trial };
    }
    if (pending && now >= pending.at) {
      cal.press(pending.t);
      pending = null;
    }
    now += 10;
  }
  return { cal, seconds: (now - start) / 1000 };
}

describe('the timing check', () => {
  it('takes about a minute for twelve tries and records each reaction', () => {
    const { cal, seconds } = run(() => 500);
    const trials = cal.trials();
    expect(trials).toHaveLength(CALIBRATION.trials);
    expect(seconds).toBeGreaterThan(40);
    expect(seconds).toBeLessThan(75);
    for (const t of trials) {
      expect(t.outcome).toBe('hit');
      expect((t.pressAt ?? 0) - t.litAt).toBeGreaterThanOrEqual(500);
      expect((t.pressAt ?? 0) - t.litAt).toBeLessThan(511);
    }
    const r = summarize(trials);
    expect(r).toMatchObject({ trials: 12, hits: 12, missRate: 0 });
    expect(r.recommendedMs).toBe(750);
  });

  it('counts late, early and missing presses, and slows down for them', () => {
    const { cal } = run((i) => (i === 3 ? 1500 : i === 7 ? null : i === 9 ? -400 : 400));
    const r = summarize(cal.trials());
    expect(r).toMatchObject({ trials: 12, hits: 9, late: 1, early: 1, none: 1 });
    expect(r.missRate).toBeCloseTo(3 / 12);
    // Reactions: nine of ~400 ms, one of 1500, plus the no-press try as 2400 → p90 is the 10th of 11 = 1500.
    expect(r.p90Ms).toBeGreaterThanOrEqual(1500);
    expect(r.p90Ms).toBeLessThan(1520);
    expect(r.recommendedMs).toBe(1750);
  });

  it('counts a phone press by when it was made, even when it arrives 300 ms later', () => {
    const { cal } = run(() => 1000, { lagMs: 300 });
    const r = summarize(cal.trials());
    expect(r.hits).toBe(12);
    expect(r.recommendedMs).toBe(1250);
  });

  it('suggests nothing when almost every press came too early', () => {
    const trials: Trial[] = Array.from({ length: 12 }, (_, i) => ({ target: i % 8, litAt: i * 5000, pressAt: i * 5000 - 300, outcome: 'early' }));
    trials[0] = { target: 0, litAt: 0, pressAt: 400, outcome: 'hit' };
    const r = summarize(trials);
    expect(r.recommendedMs).toBeNull();
    expect(describeResult(r, 1000)).toMatch(/not enough to suggest a timing.*1\.00 s/);
  });
});

describe('describeResult', () => {
  it('says what happened and what changed in plain words', () => {
    const trials: Trial[] = Array.from({ length: 12 }, (_, i) => ({ target: 0, litAt: 0, pressAt: 500 + i * 10, outcome: 'hit' }));
    trials[11] = { target: 0, litAt: 0, pressAt: 1300, outcome: 'late' };
    const text = describeResult(summarize(trials), 1000);
    expect(text).toBe(
      'You pressed in time on 11 of 12 tries (1 a little late). Nine times out of ten you pressed within 0.60 s of the target lighting up. Each item now stays lit for 0.85 s (it was 1.00 s).',
    );
  });
});
