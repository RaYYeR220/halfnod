import type { Cost } from '../types';

/**
 * A short deck of predicted targets scanned first, followed by a "more" item that opens
 * the fallback scan. Deck position i (1-based) costs i steps and one press.
 */
export function deckCost(deckIds: string[], targetId: string, fallback: Cost): Cost {
  const i = deckIds.indexOf(targetId);
  if (i >= 0) return { steps: i + 1, presses: 1 };
  return { steps: deckIds.length + 1 + fallback.steps, presses: 1 + fallback.presses };
}
