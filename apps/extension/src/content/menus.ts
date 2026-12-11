import {
  FREQ_LAYOUT,
  buildHalfnodMenu,
  buildRowColMenu,
  defaultCommands,
  isTextInput,
  optimalTree,
  readingOrder,
  rowBands,
  treeToItems,
  type El,
  type LlmRanking,
  type Macro,
  type Mode,
  type Op,
  type ScanItem,
} from '@halfnod/engine';
import type { Profile } from '../shared/settings';

/** One step of a deck card. TYPE/SELECT without a value open the chips for that field. */
export interface PlanStep {
  idx: number;
  op: Op;
  value?: string;
}

export interface DeckCard {
  label: string;
  steps: PlanStep[];
}

/** Ids of the items that only exist inside sub-menus. */
export const ITEM = Object.freeze({
  chipsKeyboard: 'chips:keyboard',
  chipsCancel: 'chips:cancel',
  kbDelete: 'kb:delete',
  kbCancel: 'kb:cancel',
  goalPhone: 'goal:phone',
  goalType: 'goal:type',
  goalClear: 'goal:clear',
  goalCancel: 'goal:cancel',
  taskStart: 'task:start',
  taskStop: 'task:stop',
  taskGiveUp: 'task:give-up',
} as const);

export const DECK_SIZE = 3;
/**
 * A value card (an action that also types or chooses a predicted value, or a model macro) is shown above
 * the page tree only when the blended probability of its element is at least this. Iteration 2 of the
 * benchmark: ungated cards never beat the tree; gated at 0.50 they are at parity with it.
 */
export const VALUE_CARD_TAU = 0.5;
export const VALUE_CARDS_MAX = 3;
const NAME_MAX = 40;
const VALUE_MAX = 30;
const CHIPS_MAX = 6;
const OPTIONS_FLAT_MAX = 9;
const TREE_MAX = 200;
const KEY_SPACE = '␣';
const KEY_ENTER = '⏎';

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

const PRIVATE_TYPES = new Set(['password', 'email', 'tel']);
const PRIVATE_WORDS = /pass|e-?mail|phone|mobile|\btel\b|card|cvv|cvc|ssn|address|street|postal|zip|birth|iban/i;

/** Fields whose values should never leave the browser, even as history. */
export function isPrivateField(el: El): boolean {
  if (PRIVATE_TYPES.has((el.inputType ?? '').toLowerCase())) return true;
  return PRIVATE_WORDS.test([el.name, el.label, el.placeholder, el.text].filter(Boolean).join(' '));
}

/** Previous-action line in Mind2Web form ("[button]  Add to cart -> CLICK"). */
export function actionRepr(el: El, op: Op, value?: string, forcePrivate = false): string {
  const head = `[${el.role || el.tag}]  ${fieldName(el)} -> ${op}`;
  if (op === 'CLICK' || value === undefined) return head;
  return `${head}: ${forcePrivate || isPrivateField(el) ? '[private]' : shorten(value, 60)}`;
}

function byProbability(probs: number[]): number[] {
  return probs
    .map((p, i) => [Number.isFinite(p) ? p : 0, i] as const)
    .filter(([p]) => p > 0)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .map(([, i]) => i);
}

/**
 * The deck: the k most likely elements as verb-first cards. A model macro takes the place of the card
 * for its first element; model values fill in what to type or choose.
 */
export function buildDeck(els: El[], probs: number[], llm: LlmRanking | null, k: number = DECK_SIZE): DeckCard[] {
  const ok = llm && llm.status === 'ok' ? llm : null;
  const cards: DeckCard[] = [];
  const labels = new Set<string>();
  for (const idx of byProbability(probs)) {
    if (cards.length >= k) break;
    const el = els[idx];
    if (!el) continue;
    const macro = ok?.macros.find((m) => m.actions.length > 1 && m.actions[0].idx === idx && m.actions.every((a) => els[a.idx]));
    let card: DeckCard;
    if (macro) card = macroCard(els, macro);
    else {
      const op = opFor(el);
      const value = op === 'CLICK' ? undefined : ok?.values[idx]?.[0];
      card = { label: actionLabel(el, op, value), steps: [value === undefined ? { idx, op } : { idx, op, value }] };
    }
    if (labels.has(card.label)) continue;
    labels.add(card.label);
    cards.push(card);
  }
  return cards;
}

export function deckItems(els: El[], cards: DeckCard[]): ScanItem[] {
  return cards.map((card, i) => ({ id: `deck:${i}`, kind: 'deck', label: card.label, elId: els[card.steps[0].idx]?.id, payload: card }));
}

function macroCard(els: El[], macro: Macro): DeckCard {
  const steps = macro.actions.map((a) => (a.value === undefined ? { idx: a.idx, op: a.op } : { idx: a.idx, op: a.op, value: a.value }));
  const label = macro.label.trim() ? shorten(macro.label, 60) : steps.map((s) => actionLabel(els[s.idx], s.op, s.value)).join(', then ');
  return { label, steps };
}

const NUMERIC = /^[-+]?\d+(?:[.,]\d+)?$/;
const DATE_INPUTS: Record<string, RegExp> = {
  date: /^\d{4}-\d{2}-\d{2}$/,
  'datetime-local': /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/,
  month: /^\d{4}-\d{2}$/,
  week: /^\d{4}-W\d{2}$/,
  time: /^\d{2}:\d{2}/,
};

/** Whether a value can go into this text field as it is (numbers into number fields, and so on). */
function fits(el: El, value: string): boolean {
  const type = (el.inputType ?? '').toLowerCase();
  if (type === 'number' || type === 'range') return NUMERIC.test(value);
  if (type === 'email') return value.includes('@');
  if (type === 'tel') return /^[+\d][\d\s().-]*$/.test(value);
  const pattern = DATE_INPUTS[type];
  return pattern ? pattern.test(value) : true;
}

export interface ValueCardOptions {
  tau?: number;
  /** Host of the page: the site's own name in the goal is never a value. */
  site?: string;
  max?: number;
  /** Option texts of the select at this element index; a chosen value must be one of them. */
  options?(idx: number): string[] | null;
  /** What the field at this index holds now: a card that would put the same value there again is left out. */
  current?(idx: number): string | null;
}

/**
 * Value cards for the top of the menu: for each element whose blended probability clears tau (most likely
 * first), the model's macros that start there, then the element itself when it is a text field or a
 * select with a value to put in (the model's values for it first, then values from the goal). Plain
 * clicks get no card: the scan tree already reaches the likeliest element first.
 */
export function valueCards(els: El[], probs: number[], llm: LlmRanking | null, goal: string | null, o: ValueCardOptions = {}): DeckCard[] {
  const tau = o.tau ?? VALUE_CARD_TAU;
  const max = o.max ?? VALUE_CARDS_MAX;
  const ok = llm && llm.status === 'ok' ? llm : null;
  const fromGoal = goalValues(goal, o.site);
  const cards: DeckCard[] = [];
  const labels = new Set<string>();
  const add = (card: DeckCard): void => {
    if (cards.length >= max || labels.has(card.label)) return;
    labels.add(card.label);
    cards.push(card);
  };
  for (const idx of byProbability(probs)) {
    if (cards.length >= max || !((probs[idx] ?? 0) >= tau)) break;
    const el = els[idx];
    if (!el) continue;
    for (const m of ok?.macros ?? []) {
      if (m.actions.length > 1 && m.actions[0].idx === idx && m.actions.every((a) => els[a.idx])) add(macroCard(els, m));
    }
    const op = opFor(el);
    if (op === 'CLICK') continue;
    const value = firstValue(el, op, [...(ok?.values[idx] ?? []), ...fromGoal], o.options?.(idx) ?? null);
    if (value === undefined) continue;
    const now = o.current?.(idx);
    if (now && norm(now) === norm(value)) continue;
    add({ label: actionLabel(el, op, value), steps: [{ idx, op, value }] });
  }
  return cards;
}

function norm(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

function firstValue(el: El, op: Op, values: string[], options: string[] | null): string | undefined {
  for (const raw of values) {
    const v = raw.replace(/\s+/g, ' ').trim();
    if (!v) continue;
    if (op === 'SELECT') {
      if (!options) return v;
      const hit = options.find((t) => norm(t) === norm(v));
      if (hit) return hit.trim();
      continue;
    }
    if (fits(el, v)) return v;
  }
  return undefined;
}

export function valueItems(els: El[], cards: DeckCard[]): ScanItem[] {
  return cards.map((card, i) => ({ id: `value:${i}`, kind: 'value', label: card.label, elId: els[card.steps[0].idx]?.id, payload: card }));
}

export function elementItem(el: El): ScanItem {
  return { id: `el:${el.id}`, kind: 'element', label: fieldName(el), elId: el.id };
}

/** The part of the page a person can see, in document coordinates. */
export interface Region {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export function inRegion(el: El, r: Region): boolean {
  const [x, y, w, h] = el.bbox;
  return y < r.bottom && y + h > r.top && x < r.right && x + w > r.left;
}

/** Optimal scan tree over the visible elements (reading order), as nested groups. */
export function pageTreeItems(els: El[], probs: number[], region: Region, max: number = TREE_MAX): ScanItem[] {
  let visible = els.map((el, i) => ({ el, p: probs[i] ?? 0 })).filter(({ el }) => inRegion(el, region));
  if (visible.length > max) visible = [...visible].sort((a, b) => b.p - a.p).slice(0, max);
  if (visible.length === 0) return [];
  const prob = new Map(visible.map(({ el, p }) => [el, p]));
  const ordered = readingOrder(visible.map(({ el }) => el));
  const { root } = optimalTree(ordered.map((el) => prob.get(el) ?? 0));
  return treeToItems(root, ordered.map(elementItem));
}

/** The deck UI (kept for A/B sessions): the deck, then the page tree under "Something else", then the commands. */
export function halfnodMenu(deck: ScanItem[], tree: ScanItem[]): ScanItem[] {
  return buildHalfnodMenu(deck, tree, defaultCommands());
}

/** The tree UI: confident value cards (if any), the page tree itself at the top level, then the commands. */
export function treeMenu(values: ScanItem[], tree: ScanItem[]): ScanItem[] {
  return [...values, ...tree, ...defaultCommands()];
}

/** Visible elements in visual rows, for standard row-column scanning. */
export function rowItems(els: El[], region: Region): ScanItem[][] {
  return rowBands(els.filter((el) => inRegion(el, region))).map((row) => row.map(elementItem));
}

export function rowColMenu(rows: ScanItem[][]): ScanItem[] {
  return buildRowColMenu(rows, defaultCommands()).map((item) => {
    if (item.kind !== 'group' || !item.children) return item;
    const names = item.children.slice(0, 3).map((c) => c.label);
    const more = item.children.length > 3 ? ' …' : '';
    return { ...item, label: `${item.label}: ${names.join(' · ')}${more}` };
  });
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

/** Lowercase letters and digits only, accents dropped: "Kraków" and "krakow" compare equal. */
function bare(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/** Whether a value is just the name of the site the page is on ("Wikipedia" on en.wikipedia.org). */
function namesSite(value: string, site: string | undefined): boolean {
  if (!site) return false;
  const v = bare(value);
  return v.length >= 3 && site.toLowerCase().split('.').some((label) => bare(label) === v);
}

/**
 * Things worth typing that the goal already spells out, in goal order: quoted text, dates (month and
 * day), numbers, and runs of up to three capitalised words (never starting at the goal's first word,
 * which is nearly always the verb). The same extraction as the benchmark's goal value chips, except that
 * on a live page the site's own name (a label of its host) is left out: it says where, not what.
 */
export function goalValues(goal: string | null, site?: string): string[] {
  if (!goal?.trim()) return [];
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
  return dedupe(found.map((f) => trimPunct(f.text))).filter((v) => !namesSite(v, site));
}

/** The profile value that fits this field, if any. */
export function profileValues(el: El, profile: Profile): string[] {
  const type = (el.inputType ?? '').toLowerCase();
  const words = [el.name, el.label, el.placeholder, el.text].filter(Boolean).join(' ').toLowerCase();
  const pick = (v: string) => (v.trim() ? [v.trim()] : []);
  if (type === 'email' || /e-?mail/.test(words)) return pick(profile.email);
  if (type === 'tel' || /phone|mobile|\btel\b/.test(words)) return pick(profile.phone);
  if (/address|street/.test(words)) return pick(profile.address);
  if (/\bname\b/.test(words) && !/user ?name|company|file|business/.test(words)) return pick(profile.name);
  return [];
}

function dedupe(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const t = v.replace(/\s+/g, ' ').trim();
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
  }
  return out;
}

/** Value chips for a text field, then the keyboard and a way out. */
export function chipItems(values: string[], max: number = CHIPS_MAX): ScanItem[] {
  const chips: ScanItem[] = dedupe(values)
    .slice(0, max)
    .map((value, i) => ({ id: `chip:${i}`, kind: 'chip', label: value, payload: { value } }));
  return [...chips, { id: ITEM.chipsKeyboard, kind: 'command', label: 'Keyboard…' }, { id: ITEM.chipsCancel, kind: 'command', label: 'Cancel' }];
}

/** Options of a select. Halfnod: predicted first, long lists as a scan tree. Row-column: document order. */
export function optionItems(options: string[], preferred: string[], mode: Mode): ScanItem[] {
  const cancel: ScanItem = { id: ITEM.chipsCancel, kind: 'command', label: 'Cancel' };
  const item = (text: string, i: number): ScanItem => ({ id: `opt:${i}`, kind: 'chip', label: text, payload: { value: text } });
  if (mode === 'rowcol') return [...options.map(item), cancel];
  const want = new Set(preferred.map((p) => p.trim().toLowerCase()));
  const indexed = options.map((text, i) => ({ text, i, hit: want.has(text.trim().toLowerCase()) }));
  const ordered = [...indexed.filter((o) => o.hit), ...indexed.filter((o) => !o.hit)];
  const items = ordered.map((o) => item(o.text, o.i));
  if (items.length <= OPTIONS_FLAT_MAX) return [...items, cancel];
  const { root } = optimalTree(ordered.map((o) => (o.hit ? 1 : 1 / ordered.length)));
  return [...treeToItems(root, items), cancel];
}

/** Lowercased words of the sources, first occurrence first, at least 3 letters. */
export function vocabulary(sources: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of sources) {
    for (const w of s.toLowerCase().split(/[^\p{L}\p{N}@.'-]+/u)) {
      const word = w.replace(/^[.'-]+|[.'-]+$/g, '');
      if (word.length < 3 || seen.has(word)) continue;
      seen.add(word);
      out.push(word);
    }
  }
  return out;
}

/** Up to k vocabulary words that complete the word being typed (none at a word boundary). */
export function completions(buffer: string, vocab: string[], k = 3): string[] {
  const m = /(\S+)$/.exec(buffer);
  if (!m) return [];
  const prefix = m[1].toLowerCase();
  const out: string[] = [];
  for (const w of vocab) {
    if (out.length >= k) break;
    if (w.startsWith(prefix)) out.push(w);
  }
  return out;
}

function keyItem(key: string, r: number, c: number): ScanItem {
  if (key === KEY_SPACE) return { id: `key:${r}:${c}`, kind: 'key', label: 'space', payload: { key: ' ' } };
  if (key === KEY_ENTER) return { id: `key:${r}:${c}`, kind: 'key', label: 'Done', payload: { key: '\n' } };
  return { id: `key:${r}:${c}`, kind: 'key', label: key, payload: { key } };
}

/** Scanning keyboard: completion slots first, then the frequency-ordered rows, then Delete and Cancel. */
export function keyboardItems(words: string[]): ScanItem[] {
  const comps: ScanItem[] = words.map((word, i) => ({ id: `comp:${i}`, kind: 'key', label: word, payload: { complete: word } }));
  const rows: ScanItem[] = FREQ_LAYOUT.map((row, r) => {
    const children = row.map((key, c) => keyItem(key, r, c));
    return { id: `kb:row:${r}`, kind: 'group', label: children.map((k) => k.label).join(' '), children };
  });
  return [...comps, ...rows, { id: ITEM.kbDelete, kind: 'command', label: 'Delete' }, { id: ITEM.kbCancel, kind: 'command', label: 'Cancel' }];
}

export interface GoalMenuState {
  /** A phone is paired: the goal can be said on it. */
  phone: boolean;
  hasGoal: boolean;
  taskRunning: boolean;
}

/** The goal menu: say it on the phone (when one is paired), type it, clear it; the task timer; Cancel. */
export function goalMenuItems(st: GoalMenuState): ScanItem[] {
  const items: ScanItem[] = [];
  if (st.phone) items.push({ id: ITEM.goalPhone, kind: 'command', label: 'Say it on your phone' });
  items.push({ id: ITEM.goalType, kind: 'command', label: 'Type it' });
  if (st.hasGoal) items.push({ id: ITEM.goalClear, kind: 'command', label: 'Clear goal' });
  if (st.taskRunning) {
    items.push({ id: ITEM.taskStop, kind: 'command', label: 'Finish task' }, { id: ITEM.taskGiveUp, kind: 'command', label: 'Give up task' });
  } else items.push({ id: ITEM.taskStart, kind: 'command', label: 'Start task' });
  items.push({ id: ITEM.goalCancel, kind: 'command', label: 'Cancel' });
  return items;
}

/** While waiting for the goal from the phone: type it here instead, or stop waiting. */
export function listenItems(): ScanItem[] {
  return [
    { id: ITEM.goalType, kind: 'command', label: 'Type it instead' },
    { id: ITEM.goalCancel, kind: 'command', label: 'Cancel' },
  ];
}
