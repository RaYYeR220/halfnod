import type { Cost } from '../types';

const SPACE = '␣';
const ENTER = '⏎';

/** Row-column scanning keyboard with rows ordered by letter frequency. */
export const FREQ_LAYOUT: string[][] = [
  [SPACE, 'e', 't', 'a', 'o', 'i'],
  ['n', 's', 'h', 'r', 'd', 'l'],
  ['c', 'u', 'm', 'w', 'f', 'g'],
  ['y', 'p', 'b', 'v', 'k', 'j'],
  ['x', 'q', 'z', '0', '1', '2'],
  ['3', '4', '5', '6', '7', '8'],
  ['9', '.', '/', '-', '@', ENTER],
];

interface KeyTable {
  cost: Map<string, number>;
  last: number;
}

const tables = new WeakMap<string[][], KeyTable>();

function keyTable(layout: string[][]): KeyTable {
  let table = tables.get(layout);
  if (!table) {
    const cost = new Map<string, number>();
    layout.forEach((row, r) =>
      row.forEach((key, c) => {
        if (!cost.has(key)) cost.set(key, r + 1 + c + 1);
      }),
    );
    const lastRow = layout[layout.length - 1] ?? [];
    table = { cost, last: layout.length + lastRow.length };
    tables.set(layout, table);
  }
  return table;
}

function keySteps(table: KeyTable, key: string): number {
  return table.cost.get(key) ?? table.last;
}

/** Lowercased per code point; any whitespace becomes the space key. */
function toKeys(text: string): string[] {
  return Array.from(text, (ch) => (/\s/.test(ch) ? SPACE : ch.toLowerCase()));
}

/** Row + column steps per character, two presses each, then enter. */
export function keyboardCost(text: string, layout: string[][] = FREQ_LAYOUT): Cost {
  const table = keyTable(layout);
  const keys = toKeys(text);
  let steps = keySteps(table, ENTER);
  for (const key of keys) steps += keySteps(table, key);
  return { steps, presses: 2 * (keys.length + 1) };
}

/**
 * Keyboard with a completion row. While the current word has a non-empty prefix, up to k
 * vocab words starting with it (vocab order) are scanned first, one step per slot, then one
 * step to skip into the letter grid. Picking a completion types the rest of the word and
 * its trailing space with a single press. Greedy: pick as soon as the exact word is shown.
 */
export function keyboardWithCompletionCost(
  text: string,
  vocab: string[],
  k: number = 3,
  layout: string[][] = FREQ_LAYOUT,
): Cost {
  const table = keyTable(layout);
  const keys = toKeys(text);
  const words = [...new Set(vocab.map((w) => w.toLowerCase()).filter((w) => w.length > 0))];

  let steps = 0;
  let presses = 0;
  let i = 0;
  let wordStart = 0;
  for (;;) {
    let wordEnd = keys.indexOf(SPACE, wordStart);
    if (wordEnd < 0) wordEnd = keys.length;
    const shown = i > wordStart ? completions(words, keys.slice(wordStart, i).join(''), k) : [];
    if (shown.length > 0) {
      const slot = shown.indexOf(keys.slice(wordStart, wordEnd).join(''));
      if (slot >= 0) {
        steps += slot + 1;
        presses += 1;
        i = keys[wordEnd] === SPACE ? wordEnd + 1 : wordEnd;
        wordStart = i;
        continue;
      }
    }
    const rowSteps = shown.length > 0 ? shown.length + 1 : 0;
    if (i >= keys.length) {
      steps += rowSteps + keySteps(table, ENTER);
      presses += 2;
      return { steps, presses };
    }
    steps += rowSteps + keySteps(table, keys[i]);
    presses += 2;
    if (keys[i] === SPACE) wordStart = i + 1;
    i++;
  }
}

function completions(words: string[], prefix: string, k: number): string[] {
  const out: string[] = [];
  for (const w of words) {
    if (out.length >= k) break;
    if (w.startsWith(prefix)) out.push(w);
  }
  return out;
}
