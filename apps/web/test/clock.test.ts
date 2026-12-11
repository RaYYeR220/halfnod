import { createScanner, type ScanItem } from '@halfnod/engine';
import { describe, expect, it } from 'vitest';
import { correctPress, estimateOffset, type PingSample } from '../src/lib/rtc';

/** Small deterministic PRNG (mulberry32) so jitter is random but repeatable. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Link {
  /** remote clock − local clock. */
  offset: number;
  /** One-way delay before jitter, each direction. */
  baseMs: number;
  /** Extra delay per direction, uniform in [0, jitterMs). */
  jitterMs: number;
  /** Chance that one direction of a ping is stuck behind a 150 ms queue (Wi-Fi retries, a busy radio). */
  spikeRate: number;
}

/** Eight pings over the link starting at local time t, one every 100 ms. */
function pings(link: Link, rand: () => number, t = 1_765_400_000_000): PingSample[] {
  const out: PingSample[] = [];
  for (let i = 0; i < 8; i++) {
    const t0 = t + i * 100;
    const leg = () => link.baseMs + rand() * link.jitterMs + (rand() < link.spikeRate ? 150 : 0);
    const up = leg();
    const down = leg();
    out.push({ t0, tRemote: t0 + up + link.offset, t1: t0 + up + down });
  }
  return out;
}

describe('estimateOffset', () => {
  it('finds the true offset within 5 ms through Wi-Fi-like jitter and queueing spikes', () => {
    for (let seed = 1; seed <= 500; seed++) {
      const rand = rng(seed);
      const link: Link = { offset: (rand() - 0.5) * 120_000, baseMs: 3 + rand() * 40, jitterMs: 8, spikeRate: 0.1 };
      const est = estimateOffset(pings(link, rand));
      expect(est, `seed ${seed}`).not.toBeNull();
      expect(Math.abs((est?.offsetMs ?? Infinity) - link.offset), `seed ${seed}`).toBeLessThanOrEqual(5);
    }
  });

  it('beats the plain average of all eight pings, which the spikes drag off', () => {
    let worstAvg = 0;
    let worstBest4 = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const rand = rng(seed);
      const link: Link = { offset: 2500, baseMs: 10, jitterMs: 8, spikeRate: 0.1 };
      const samples = pings(link, rand);
      const avg = samples.reduce((s, p) => s + p.tRemote - (p.t0 + p.t1) / 2, 0) / samples.length;
      worstAvg = Math.max(worstAvg, Math.abs(avg - link.offset));
      worstBest4 = Math.max(worstBest4, Math.abs((estimateOffset(samples)?.offsetMs ?? Infinity) - link.offset));
    }
    expect(worstBest4).toBeLessThanOrEqual(5);
    expect(worstAvg).toBeGreaterThan(20);
  });

  it('reports the round trip of the samples it used and copes with few or bad samples', () => {
    const est = estimateOffset(pings({ offset: 100, baseMs: 15, jitterMs: 0, spikeRate: 0 }, rng(7)));
    expect(est).toEqual({ offsetMs: 100, rttMs: 30, samples: 8 });
    expect(estimateOffset([])).toBeNull();
    expect(estimateOffset([{ t0: 10, t1: 5, tRemote: 7 }])).toBeNull();
    expect(estimateOffset([{ t0: 0, t1: 40, tRemote: 1020 }])?.offsetMs).toBe(1000);
  });
});

describe('a corrected phone press on the scanner', () => {
  const items: ScanItem[] = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, kind: 'element', label: id.toUpperCase() }));

  it('with a 300 ms one-way delay selects what was highlighted when the phone was pressed', () => {
    const INTERVAL = 250;
    const DELAY = 300;
    for (let seed = 1; seed <= 100; seed++) {
      const rand = rng(seed);
      const offset = (rand() - 0.5) * 60_000;
      let now = 1_765_400_000_000;
      const scanner = createScanner({ intervalMs: INTERVAL, loopsBeforePause: 0, now: () => now });
      scanner.load(items);

      // Clock sync over the same slow link, with a few milliseconds of jitter each way.
      const est = estimateOffset(pings({ offset, baseMs: DELAY, jitterMs: 6, spikeRate: 0.1 }, rand, now));

      // The person presses while some item is lit; the press reaches the computer 300 ms later.
      const tPress = now + 2000 + rand() * 3000;
      const litAtPress = scanner.tick(tPress).level[scanner.tick(tPress).index].id;
      const arrival = tPress + DELAY + rand() * 6;
      now = arrival;
      const litAtArrival = scanner.tick(arrival);
      const c = correctPress(tPress + offset, arrival, est, 2000);

      expect(Math.abs(c.t - tPress), `seed ${seed}`).toBeLessThanOrEqual(5);
      // Without correction the press would land on a later item.
      expect(litAtArrival.level[litAtArrival.index].id, `seed ${seed}`).not.toBe(litAtPress);
      const near = (tPress - scanner.state().startedAt) % INTERVAL;
      // Presses within the estimate's error of a highlight boundary are a coin toss; everything else must match.
      if (near > 5 && near < INTERVAL - 5) expect(scanner.press(c.t).selected?.id, `seed ${seed}`).toBe(litAtPress);
    }
  });
});
