import { DEFAULT_VIEWPORT, type Step, type Viewport } from '../types';
import { FEATURE_NAMES, featurize } from './features';

export interface LinearWeights {
  names: string[];
  w: number[];
  b: number;
}

export function softmax(scores: number[]): number[] {
  if (scores.length === 0) return [];
  let max = -Infinity;
  for (const s of scores) if (s > max) max = s;
  const e = scores.map((s) => Math.exp(s - max));
  const z = e.reduce((s, x) => s + x, 0);
  return e.map((x) => x / z);
}

/** Softmax over elements of feats·w + b. Columns must follow weights.names. */
export function linearProbs(feats: number[][], weights: LinearWeights): number[] {
  const { w, b } = weights;
  const scores = feats.map((row) => {
    if (row.length !== w.length) throw new RangeError(`feature row has ${row.length} columns, weights have ${w.length}`);
    let s = b;
    for (let j = 0; j < w.length; j++) s += row[j] * w[j];
    return s;
  });
  return softmax(scores);
}

/** Weights reordered to the given feature names; names the weights lack get 0. */
export function alignWeights(weights: LinearWeights, names: readonly string[] = FEATURE_NAMES): LinearWeights {
  const byName = new Map(weights.names.map((name, i) => [name, weights.w[i] ?? 0]));
  return { names: [...names], w: names.map((name) => byName.get(name) ?? 0), b: weights.b };
}

export function featureProbs(
  step: Pick<Step, 'els' | 'prev'>,
  goal: string | null,
  weights: LinearWeights,
  vp: Viewport = DEFAULT_VIEWPORT,
): number[] {
  return linearProbs(featurize(step, goal, vp), alignWeights(weights));
}
