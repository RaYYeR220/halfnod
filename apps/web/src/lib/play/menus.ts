import {
  FREQ_LAYOUT,
  buildRowColMenu,
  isTextInput,
  optimalTree,
  pages,
  readingOrder,
  rowBands,
  treeToItems,
  type El,
  type Op,
  type ScanItem,
} from '@halfnod/engine';
import type { Macro, StepModel } from './pack';

/*
 * The menus /play scans. Card, chip and keyboard items follow the extension
 * (apps/extension/src/content/menus.ts: fieldName, opFor, actionLabel, valueCards, chipItems, keyboardItems);
 * chips, completions and the select option estimate follow the benchmark (bench/src/methods.ts,
 * packages/engine keyboardWithCompletionCost) so that a perfect presser costs what the benchmark measured.
 */

// ---------------------------------------------------------------------------
// Names and labels (extension)

const NAME_MAX = 40;
const VALUE_MAX = 30;

function shorten(s: string, max: number): string {
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** What a person would call the element. */
export function fieldName(el: El): string {
  const name = [el.label, el.placeholder, el.text, el.name].find((s) => s && s.trim());
  return shorten(name ?? el.tag, NAME_MAX);
}

export function opFor(el: El): Op {
  const tag = el.tag.toLowerCase();
  if (tag === 'select') return 'SELECT';
  if (tag === 'input' || tag === 'textarea') return isTextInput(el) ? 'TYPE' : 'CLICK';
  const role = (el.role ?? '').toLowerCase();
  return role === 'textbox' || role === 'searchbox' ? 'TYPE' : 'CLICK';
}

/** Verb-first card text: Click "Add to cart", Type "boots" into Search, Choose in Country… */
export function actionLabel(el: El, op: Op, value?: string): string {
  const name = fieldName(el);
  if (op === 'CLICK') return `Click "${name}"`;
  const v = value?.trim() ? shorten(value, VALUE_MAX) : '';
  if (op === 'TYPE') return v ? `Type "${v}" into ${name}` : `Type into ${name}…`;
  return v ? `Choose "${v}" in ${name}` : `Choose in ${name}…`;
}

export function elementItem(el: El): ScanItem {
  return { id: `el:${el.id}`, kind: 'element', label: fieldName(el), elId: el.id };
}

// ---------------------------------------------------------------------------
// Values (benchmark normalisation and goal extraction)

/** Trim, collapse whitespace, lowercase: how chips and cards are matched against the gold value. */
export function normValue(s: string | undefined): string {
  return (s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function rawWords(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function wordOffset(text: string[], v: string[]): number {
  if (v.length === 0) return -1;
  for (let o = 0; o + v.length <= text.length; o++) {
    let hit = true;
    for (let j = 0; j < v.length; j++) {
      if (text[o + j] !== v[j]) {
        hit = false;
        break;
      }
    }
    if (hit) return o;
  }
  return -1;
}

/** Whether the value's words occur in order in a select's text, i.e. it is one of its visible options. */
export function isVisibleOption(selectText: string, value: string): boolean {
  return wordOffset(rawWords(selectText), rawWords(value)) >= 0;
}

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const DATE_RES = [
  new RegExp(`\\b${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?\\b`, 'giu'),
  new RegExp(`\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b(?:,?\\s+\\d{4})?`, 'giu'),
];
const QUOTED_RE = /(?:^|[\s(])["“'‘]([^"“”'‘’]{1,60})["”'’](?=$|[\s.,;:!?)])/gu;
const NUMBER_RE = /(?<![\p{L}\p{N}])[$€£]?\p{N}[\p{N}\p{L},.:/$%-]*/gu;
const WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}'’&.-]*/gu;

function trimPunct(s: string): string {
  return s.replace(/^[\s,.;:!?()"“”]+|[\s,.;:!?()"“”]+$/g, '');
}

/**
 * Substrings of the goal that look like something to type or choose, in goal order: quoted strings, dates,
 * numbers and runs of up to three capitalised words (never starting at the goal's first word).
 */
export function goalValueChips(goal: string | null): string[] {
  if (!goal) return [];
  const found: { at: number; text: string }[] = [];
  for (const m of goal.matchAll(QUOTED_RE)) found.push({ at: m.index + m[0].indexOf(m[1]), text: m[1] });
  for (const re of DATE_RES) for (const m of goal.matchAll(re)) found.push({ at: m.index, text: m[0] });
  for (const m of goal.matchAll(NUMBER_RE)) found.push({ at: m.index, text: m[0] });

  const words = [...goal.matchAll(WORD_RE)].map((m) => ({ at: m.index, text: trimPunct(m[0]) }));
  let i = 1;
  while (i < words.length) {
    const before = goal.slice(0, words[i].at).trimEnd();
    if (!/^\p{Lu}/u.test(words[i].text) || /[.!?]$/.test(before)) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < words.length && j - i < 3 && /^[\p{Lu}\p{N}]/u.test(words[j].text)) {
      const gap = goal.slice(words[j - 1].at + words[j - 1].text.length, words[j].at);
      if (!/^\s+$/.test(gap)) break;
      j++;
    }
    found.push({ at: words[i].at, text: goal.slice(words[i].at, words[j - 1].at + words[j - 1].text.length).replace(/['’]s$/u, '') });
    i = j;
  }

  found.sort((a, b) => a.at - b.at || b.text.length - a.text.length);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const f of found) {
    const t = trimPunct(f.text);
    const k = normValue(t);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(t);
  }
  return out;
}

/** Lowercase letters and digits only, accents dropped. */
function bare(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Whether a value is just the name of the site ("tripadvisor" on tripadvisor). */
function namesSite(value: string, site: string | undefined): boolean {
  if (!site) return false;
  const v = bare(value);
  return v.length >= 3 && site.toLowerCase().split('.').some((label) => bare(label) === v);
}

/** The extension's goal values: the goal chips without the site's own name. */
export function goalValues(goal: string | null, site?: string): string[] {
  return goalValueChips(goal).filter((v) => !namesSite(v, site));
}

export const MAX_LLM_CHIPS = 3;

/** Value chips for a field: the model's values for it (at most 3), then goal substrings (bench chipsFor). */
export function chipsFor(llmValues: string[] | undefined, goal: string | null): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (v: string) => {
    const k = normValue(v);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(v.trim());
  };
  (llmValues ?? []).slice(0, MAX_LLM_CHIPS).forEach(add);
  goalValueChips(goal).forEach(add);
  return out;
}

/** Completion vocabulary from a goal: its words, lowercased, first occurrence order (bench goalVocab). */
export function goalVocab(goal: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of goal.split(/\s+/)) {
    for (const w of [raw.toLowerCase(), trimPunct(raw).toLowerCase()]) {
      if (w && !seen.has(w)) {
        seen.add(w);
        out.push(w);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Value cards (extension valueCards, fed from the pack's predictions)

export const VALUE_CARD_TAU = 0.5;
export const VALUE_CARDS_MAX = 3;

export interface PlanStep {
  idx: number;
  op: Op;
  value?: string;
}

export interface DeckCard {
  label: string;
  steps: PlanStep[];
}

const NUMERIC = /^[-+]?\d+(?:[.,]\d+)?$/;
const DATE_INPUTS: Record<string, RegExp> = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  'datetime-local': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/,
  month: /^\d{4}-\d{2}$/,
  week: /^\d{4}-W\d{2}$/,
  time: /^\d{2}:\d{2}/,
};

function fits(el: El, value: string): boolean {
  const type = (el.inputType ?? '').toLowerCase();
  if (type === 'number' || type === 'range') return NUMERIC.test(value);
  if (type === 'email') return value.includes('@');
  if (type === 'tel') return /^[+\d][\d\s().-]*$/.test(value);
  const pattern = DATE_INPUTS[type];
  return pattern ? pattern.test(value) : true;
}

function firstValue(el: El, op: Op, values: string[]): string | undefined {
  for (const raw of values) {
    const v = raw.replace(/\s+/g, ' ').trim();
    if (!v) continue;
    if (op === 'SELECT') {
      if (isVisibleOption(el.text, v)) return v;
      continue;
    }
    if (fits(el, v)) return v;
  }
  return undefined;
}

function byProbability(probs: number[]): number[] {
  return probs
    .map((p, i) => [Number.isFinite(p) ? p : 0, i] as const)
    .filter(([p]) => p > 0)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .map(([, i]) => i);
}

function macroCard(els: El[], macro: Macro): DeckCard {
  const steps = macro.actions.map((a) => (a.value === undefined ? { idx: a.idx, op: a.op } : { idx: a.idx, op: a.op, value: a.value }));
  const label = macro.label.trim() ? shorten(macro.label, 60) : steps.map((s) => actionLabel(els[s.idx], s.op, s.value)).join(', then ');
  return { label, steps };
}

/**
 * Value cards for the top of the menu: for each element whose blended probability clears tau (most likely
 * first), the model's macros that start there, then the element itself when it is a text field or a select
 * with a value to put in (the model's values first, then values from the goal). Plain clicks get no card.
 */
export function valueCards(
  els: El[],
  probs: number[],
  model: { values: Record<number, string[]>; macros: Macro[] },
  goal: string | null,
  site?: string,
  tau: number = VALUE_CARD_TAU,
): DeckCard[] {
  const fromGoal = goalValues(goal, site);
  const cards: DeckCard[] = [];
  const labels = new Set<string>();
  const add = (card: DeckCard): void => {
    if (cards.length >= VALUE_CARDS_MAX || labels.has(card.label)) return;
    labels.add(card.label);
    cards.push(card);
  };
  for (const idx of byProbability(probs)) {
    if (cards.length >= VALUE_CARDS_MAX || !((probs[idx] ?? 0) >= tau)) break;
    const el = els[idx];
    if (!el) continue;
    for (const m of model.macros) {
      if (m.actions.length > 1 && m.actions[0].idx === idx && m.actions.every((a) => els[a.idx])) add(macroCard(els, m));
    }
    const op = opFor(el);
    if (op === 'CLICK') continue;
    const value = firstValue(el, op, [...(model.values[idx] ?? []), ...fromGoal]);
    if (value === undefined) continue;
    add({ label: actionLabel(el, op, value), steps: [{ idx, op, value }] });
  }
  return cards;
}

export function valueItems(els: El[], cards: DeckCard[]): ScanItem[] {
  return cards.map((card, i) => ({ id: `value:${i}`, kind: 'value', label: card.label, elId: els[card.steps[0].idx]?.id, payload: card }));
}

// ---------------------------------------------------------------------------
// Top-level menus

export const CMD = Object.freeze({
  nextPage: 'cmd:next-page',
  pause: 'cmd:pause',
} as const);

const PAUSE: ScanItem = { id: CMD.pause, kind: 'command', label: 'Pause' };

/** Optimal scan tree over every candidate in reading order (the benchmark's Halfnod tree). */
export function halfnodTree(model: Pick<StepModel, 'cands' | 'probs'>): ScanItem[] {
  if (model.cands.length === 0) return [];
  const at = new Map(model.cands.map((el, i) => [el, i]));
  const ordered = readingOrder(model.cands);
  const { root } = optimalTree(ordered.map((el) => model.probs[at.get(el) as number] ?? 0));
  return treeToItems(root, ordered.map(elementItem));
}

/** Halfnod: confident value cards, the page tree itself at the top level, then the commands. */
export function halfnodMenu(values: ScanItem[], tree: ScanItem[]): ScanItem[] {
  return [...values, ...tree, PAUSE];
}

/** Viewport pages of the candidates (1280×1080, scrollTop 0), each in visual rows. */
export function rowColPages(cands: El[]): El[][][] {
  return pages(cands).map((page) => rowBands(page));
}

/** Standard row-column scanning of one viewport page: its rows, then "Next page", then Pause. */
export function rowColMenu(rows: El[][], page: number, pageCount: number): ScanItem[] {
  const commands: ScanItem[] = [];
  if (pageCount > 1) {
    commands.push({ id: CMD.nextPage, kind: 'command', label: page + 1 < pageCount ? 'Next page' : 'Back to the top' });
  }
  commands.push(PAUSE);
  return buildRowColMenu(rows.map((row) => row.map(elementItem)), commands).map((item) => {
    if (item.kind !== 'group' || !item.children) return item;
    const names = item.children.slice(0, 3).map((c) => c.label);
    const more = item.children.length > 3 ? ' …' : '';
    return { ...item, label: `${item.label}: ${names.join(' · ')}${more}` };
  });
}

// ---------------------------------------------------------------------------
// Chips, options, keyboard

export const ITEM = Object.freeze({
  chipsKeyboard: 'chips:keyboard',
  chipsOptions: 'chips:options',
  chipsCancel: 'chips:cancel',
  kbLetters: 'kb:letters',
  kbDelete: 'kb:delete',
  kbCancel: 'kb:cancel',
} as const);

/** Value chips, then "Keyboard…" (or "All options…" for a select), then Cancel. */
export function chipItems(values: string[], op: Op): ScanItem[] {
  const chips: ScanItem[] = values.map((value, i) => ({ id: `chip:${i}`, kind: 'chip', label: value, payload: { value } }));
  const more: ScanItem =
    op === 'SELECT' ? { id: ITEM.chipsOptions, kind: 'command', label: 'All options…' } : { id: ITEM.chipsKeyboard, kind: 'command', label: 'Keyboard…' };
  return [...chips, more, { id: ITEM.chipsCancel, kind: 'command', label: 'Cancel' }];
}

/**
 * The options of a select as far as its text shows them. The data keeps a select's options only as one
 * text, so the list is estimated as the benchmark does: chunks of as many words as the value has, with the
 * value itself where it first occurs.
 */
export function selectOptions(selectText: string, value: string): string[] {
  const words = rawWords(selectText);
  const v = rawWords(value);
  const per = Math.max(1, v.length);
  const at = wordOffset(words, v);
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    if (i === at) {
      out.push(value.trim());
      i += v.length;
      continue;
    }
    const end = at > i ? Math.min(i + per, at) : i + per;
    out.push(words.slice(i, end).join(' '));
    i = end;
  }
  if (at < 0) out.push(value.trim());
  return out;
}

export function optionItems(options: string[]): ScanItem[] {
  return [
    ...options.map((text, i): ScanItem => ({ id: `opt:${i}`, kind: 'chip', label: text, payload: { value: text } })),
    { id: ITEM.chipsCancel, kind: 'command', label: 'Cancel' },
  ];
}

export const KEY_SPACE = '␣';
export const KEY_ENTER = '⏎';

function keyItem(key: string, r: number, c: number): ScanItem {
  if (key === KEY_SPACE) return { id: `key:${r}:${c}`, kind: 'key', label: 'space', payload: { key: ' ' } };
  if (key === KEY_ENTER) return { id: `key:${r}:${c}`, kind: 'key', label: 'Done', payload: { key: '\n' } };
  return { id: `key:${r}:${c}`, kind: 'key', label: key, payload: { key } };
}

export function keyboardRows(): ScanItem[] {
  return FREQ_LAYOUT.map((row, r) => {
    const children = row.map((key, c) => keyItem(key, r, c));
    return { id: `kb:row:${r}`, kind: 'group', label: children.map((k) => k.label).join(' '), children };
  });
}

/**
 * Scanning keyboard. With completions on screen they come first and the letter grid is one more item
 * ("Letters"), as the benchmark's completion keyboard counts it; without, the rows are the top level.
 * Delete and Cancel close the list.
 */
export function keyboardItems(completions: string[]): ScanItem[] {
  const rows = keyboardRows();
  const comps: ScanItem[] = completions.map((word, i) => ({ id: `comp:${i}`, kind: 'key', label: word, payload: { complete: word } }));
  const grid: ScanItem[] = comps.length > 0 ? [{ id: ITEM.kbLetters, kind: 'group', label: 'Letters', children: rows }] : rows;
  return [...comps, ...grid, { id: ITEM.kbDelete, kind: 'command', label: 'Delete' }, { id: ITEM.kbCancel, kind: 'command', label: 'Cancel' }];
}

/** Up to k vocabulary words starting with the word being typed (none at a word boundary). */
export function completionsFor(buffer: string, vocab: string[], k = 3): string[] {
  const prefix = buffer.slice(buffer.lastIndexOf(' ') + 1).toLowerCase();
  if (!prefix) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of vocab) {
    const w = raw.toLowerCase();
    if (!w || seen.has(w)) continue;
    seen.add(w);
    if (out.length >= k) break;
    if (w.startsWith(prefix)) out.push(w);
  }
  return out;
}

const TYPEABLE = new Set(FREQ_LAYOUT.flat().filter((k) => k !== KEY_SPACE && k !== KEY_ENTER));

/**
 * Text as the scanning keyboard can type it: lowercase, accents dropped, whitespace as single spaces,
 * characters the keyboard does not have (commas, quotes…) left out.
 */
export function typeable(text: string): string {
  const out = Array.from(text.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase())
    .map((ch) => (/\s/.test(ch) ? ' ' : TYPEABLE.has(ch) ? ch : ''))
    .join('');
  return out.replace(/ +/g, ' ').trim();
}
