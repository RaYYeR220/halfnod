import { describe, expect, it } from 'vitest';
import { DEFAULT_NOISE, noisyExpected, seconds } from '../src/index';

describe('noisyExpected', () => {
  it('equals the clean cost without errors', () => {
    expect(noisyExpected({ steps: 10, presses: 2 }, { e: 0, undo: 2 })).toBe(10);
  });

  it('inflates by retries and undo cost with mistimed presses', () => {
    // q = 1 - 0.85^2 = 0.2775; 10 / 0.7225 + 2 * 0.2775 / 0.7225
    expect(noisyExpected({ steps: 10, presses: 2 }, { e: 0.15, undo: 2 })).toBeCloseTo(14.61, 2);
  });

  it('grows with the number of presses', () => {
    const n = { e: 0.15, undo: 2 };
    expect(noisyExpected({ steps: 10, presses: 3 }, n)).toBeGreaterThan(noisyExpected({ steps: 10, presses: 2 }, n));
  });

  it('leaves a press-free cost unchanged', () => {
    expect(noisyExpected({ steps: 7, presses: 0 }, { e: 0.15, undo: 2 })).toBe(7);
  });

  it('defaults to e = 0.15 and undo = 2', () => {
    expect(DEFAULT_NOISE).toEqual({ e: 0.15, undo: 2 });
  });
});

describe('seconds', () => {
  it('multiplies steps by the scan interval', () => {
    expect(seconds(10, 0.52)).toBeCloseTo(5.2, 10);
    expect(seconds(10, 1.5)).toBe(15);
  });

  it('defaults to a 1 s interval', () => {
    expect(seconds(10)).toBe(10);
  });
});
