import defaultWeights from './weights.default.json';
import goalWeights from './weights.goal.json';
import nogoalWeights from './weights.nogoal.json';
import type { LinearWeights } from './linear';

export { FEATURE_NAMES, featurize, elementDoc, goalHasValue, isTextInput } from './features';
export { linearProbs, featureProbs, alignWeights, softmax, type LinearWeights } from './linear';
export { tokens, bm25, parsePrev, type PrevAction } from './text';
export { inFilter, candidateStep, INTERACTIVE_TAGS, INTERACTIVE_ROLES } from './filter';

/** Hand-set weights; GOAL_WEIGHTS and NOGOAL_WEIGHTS are fitted on Mind2Web train tasks. */
export const DEFAULT_WEIGHTS: LinearWeights = defaultWeights;
export const GOAL_WEIGHTS: LinearWeights = goalWeights;
export const NOGOAL_WEIGHTS: LinearWeights = nogoalWeights;
export {
  buildPrompt,
  parseRanking,
  blendProbs,
  llmRank,
  llmCandidates,
  LLM_TOP_K,
  BLEND_WITH_GOAL,
  BLEND_WITHOUT_GOAL,
  type LlmRequest,
  type Transport,
  type LlmStatus,
  type LlmRanking,
  type LlmResult,
  type Macro,
  type MacroAction,
} from './llm';
