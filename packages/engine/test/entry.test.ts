import { describe, expect, it } from 'vitest';
import {
  FREQ_LAYOUT,
  chipsCost,
  keyboardCost,
  keyboardWithCompletionCost,
  selectBaselineCost,
} from '../src/index';

describe('FREQ_LAYOUT', () => {
  it('is a 7x6 frequency-ordered grid with space first and enter last', () => {
    expect(FREQ_LAYOUT).toHaveLength(7);
    for (const row of FREQ_LAYOUT) expect(row).toHaveLength(6);
    expect(FREQ_LAYOUT[0]).toEqual(['␣', 'e', 't', 'a', 'o', 'i']);
    expect(FREQ_LAYOUT[6]).toEqual(['9', '.', '/', '-', '@', '⏎']);
  });
});

describe('keyboardCost', () => {
  it('charges row + column per character plus enter', () => {
    expect(keyboardCost('e')).toEqual({ steps: 1 + 2 + 7 + 6, presses: 4 });
  });

  it('charges only enter for empty text', () => {
    expect(keyboardCost('')).toEqual({ steps: 13, presses: 2 });
  });

  it('lowercases input', () => {
    expect(keyboardCost('E')).toEqual(keyboardCost('e'));
  });

  it('maps spaces to the space key', () => {
    expect(keyboardCost(' ')).toEqual({ steps: 2 + 13, presses: 4 });
  });

  it('charges unknown characters as the last cell', () => {
    expect(keyboardCost('é')).toEqual({ steps: 13 + 13, presses: 4 });
    expect(keyboardCost('!')).toEqual(keyboardCost('é'));
  });

  it('sums a word', () => {
    // s(2,2) e(1,2) a(1,4) t(1,3) t(1,3) l(2,6) e(1,2) + enter(7,6)
    expect(keyboardCost('seattle')).toEqual({ steps: 4 + 3 + 5 + 4 + 4 + 8 + 3 + 13, presses: 16 });
  });

  it('accepts a custom layout', () => {
    const layout = [
      ['a', 'b'],
      ['c', '⏎'],
    ];
    expect(keyboardCost('b', layout)).toEqual({ steps: 3 + 4, presses: 4 });
  });
});

describe('keyboardWithCompletionCost', () => {
  it('beats the plain keyboard when the word is in the vocabulary', () => {
    const plain = keyboardCost('seattle');
    const completed = keyboardWithCompletionCost('seattle', ['seattle']);
    expect(completed.steps).toBeLessThan(plain.steps);
    // s via grid (no prefix yet), completion slot 1, then enter with an empty prefix
    expect(completed).toEqual({ steps: 4 + 1 + 13, presses: 5 });
  });

  it('matches the vocabulary case-insensitively', () => {
    expect(keyboardWithCompletionCost('Seattle', ['SEATTLE'])).toEqual({ steps: 18, presses: 5 });
  });

  it('pays for scanning the completion row and the skip step when typing letters', () => {
    // c(3,1); then "a" after 2 shown slots + skip; then "t" after 2 shown + skip; "cat" has no matches
    expect(keyboardWithCompletionCost('cat', ['car', 'cab'])).toEqual({
      steps: 4 + (2 + 1 + 5) + (2 + 1 + 4) + 13,
      presses: 8,
    });
  });

  it('completes each word and consumes its trailing space', () => {
    // n(2,1), slot 1 "new ", y(4,1), slot 1 "york ", enter
    expect(keyboardWithCompletionCost('new york', ['new', 'york'])).toEqual({
      steps: 3 + 1 + 5 + 1 + 13,
      presses: 2 + 1 + 2 + 1 + 2,
    });
  });

  it('shows only the top k matches in vocabulary order', () => {
    const vocab = ['sa', 'sb', 'sc', 'seattle'];
    // k=3: after "s" seattle is hidden, type "e" behind 3 slots + skip, then slot 1
    expect(keyboardWithCompletionCost('seattle', vocab)).toEqual({
      steps: 4 + (3 + 1 + 3) + 1 + 13,
      presses: 7,
    });
    // k=4: seattle is the 4th slot right after "s"
    expect(keyboardWithCompletionCost('seattle', vocab, 4)).toEqual({ steps: 4 + 4 + 13, presses: 5 });
  });

  it('equals the plain keyboard with an empty vocabulary', () => {
    expect(keyboardWithCompletionCost('hello world', [])).toEqual(keyboardCost('hello world'));
  });
});

describe('chipsCost', () => {
  const fb = { steps: 20, presses: 6 };

  it('selects a chip by exact trimmed case-insensitive match', () => {
    expect(chipsCost(['New York', '08817'], '08817 ', fb)).toEqual({ steps: 2, presses: 1 });
    expect(chipsCost(['New York', '08817'], 'new york', fb)).toEqual({ steps: 1, presses: 1 });
  });

  it('falls back after scanning all chips and a more item', () => {
    expect(chipsCost(['New York', '08817'], 'Boston', fb)).toEqual({ steps: 3 + 20, presses: 7 });
  });

  it('does not accept partial matches', () => {
    expect(chipsCost(['New York City'], 'New York', fb)).toEqual({ steps: 2 + 20, presses: 7 });
  });
});

describe('selectBaselineCost', () => {
  const options = ['Economy', 'Business', 'First'];

  it('scans options linearly', () => {
    expect(selectBaselineCost(options, 'business')).toEqual({ steps: 2, presses: 1 });
    expect(selectBaselineCost(options, ' First ')).toEqual({ steps: 3, presses: 1 });
  });

  it('charges a full pass plus one for an unknown value', () => {
    expect(selectBaselineCost(options, 'Premium')).toEqual({ steps: 4, presses: 1 });
  });
});
