import type { Cost } from './types';

export interface Noise {
  /** Probability that a single press is mistimed. */
  e: number;
  /** Steps spent undoing a wrong selection. */
  undo: number;
}

export const DEFAULT_NOISE: Noise = Object.freeze({ e: 0.15, undo: 2 });

/**
 * Expected steps when any mistimed press forces an undo and a full retry.
 * q = 1 - (1 - e)^presses is the failure chance per attempt, so attempts are geometric:
 * E = steps / (1 - q) + undo * q / (1 - q).
 */
export function noisyExpected(c: Cost, n: Noise): number {
  const ok = (1 - n.e) ** c.presses;
  return c.steps / ok + (n.undo * (1 - ok)) / ok;
}

export function seconds(steps: number, intervalS: number = 1.0): number {
  return steps * intervalS;
}
