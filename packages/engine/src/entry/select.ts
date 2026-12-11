import type { Cost } from '../types';

function norm(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Value chips scanned linearly, followed by a "more" item that opens the fallback entry.
 * A chip matches when it equals the value after trimming, whitespace collapsing and lowercasing.
 */
export function chipsCost(chips: string[], value: string, fallback: Cost): Cost {
  const v = norm(value);
  const i = chips.findIndex((chip) => norm(chip) === v);
  if (i >= 0) return { steps: i + 1, presses: 1 };
  return { steps: chips.length + 1 + fallback.steps, presses: 1 + fallback.presses };
}

/** Linear scan over a native select's options; an unknown value costs a full pass plus one. */
export function selectBaselineCost(optionTexts: string[], value: string): Cost {
  const v = norm(value);
  const i = optionTexts.findIndex((opt) => norm(opt) === v);
  return { steps: i >= 0 ? i + 1 : optionTexts.length + 1, presses: 1 };
}
