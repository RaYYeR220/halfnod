import defaultWeights from './weights.default.json';
import type { LinearWeights } from './linear';

export { FEATURE_NAMES, featurize, elementDoc, goalHasValue, isTextInput } from './features';
export { linearProbs, featureProbs, alignWeights, softmax, type LinearWeights } from './linear';
export { tokens, bm25, parsePrev, type PrevAction } from './text';

export const DEFAULT_WEIGHTS: LinearWeights = defaultWeights;
