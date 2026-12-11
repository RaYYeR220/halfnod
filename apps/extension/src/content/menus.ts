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
  goalType: 'goal:type',
  goalClear: 'goal:clear',
  goalCancel: 'goal:cancel',
  taskStart: 'task:start',
  taskStop: 'task:stop',
} as const);

export const DECK_SIZE = 3;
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
    if (macro) {
      const steps = macro.actions.map((a) => (a.value === undefined ? { idx: a.idx, op: a.op } : { idx: a.idx, op: a.op, value: a.value }));
      const label = macro.label.trim() ? shorten(macro.label, 60) : steps.map((s) => actionLabel(els[s.idx], s.op, s.value)).join(', then ');
      card = { label, steps };
    } else {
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

export function halfnodMenu(deck: ScanItem[], tree: ScanItem[]): ScanItem[] {
  return buildHalfnodMenu(deck, tree, defaultCommands());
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

/** Things worth typing that the goal already spells out: quoted text, numbers, names. */
export function goalValues(goal: string | null): string[] {
  if (!goal?.trim()) return [];
  const out: string[] = [];
  const quoted = /["“'‘]([^"”'’]+)["”'’]/gu;
  for (const m of goal.matchAll(quoted)) out.push(m[1].trim());
  const rest = goal.replace(quoted, ' ');
  for (const m of rest.matchAll(/[$€£]?\p{N}[\p{N}.,:/-]*/gu)) out.push(m[0]);
  const words = rest.trim().split(/\s+/).slice(1);
  let run: string[] = [];
  const flush = () => {
    if (run.length > 0) out.push(run.join(' '));
    run = [];
  };
  for (const w of words) {
    const clean = w.replace(/[^\p{L}\p{N}'-]/gu, '');
    if (/^\p{Lu}/u.test(clean)) run.push(clean);
    else flush();
  }
  flush();
  return dedupe(out);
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

export function goalMenuItems(suggestions: string[], hasGoal: boolean, taskRunning: boolean): ScanItem[] {
  const items: ScanItem[] = dedupe(suggestions)
    .slice(0, 6)
    .map((goal, i) => ({ id: `goal:s${i}`, kind: 'chip', label: goal, payload: { goal } }));
  items.push({ id: ITEM.goalType, kind: 'command', label: 'Type a goal…' });
  if (hasGoal) items.push({ id: ITEM.goalClear, kind: 'command', label: 'Clear goal' });
  items.push(taskRunning ? { id: ITEM.taskStop, kind: 'command', label: 'Finish task' } : { id: ITEM.taskStart, kind: 'command', label: 'Start task' });
  items.push({ id: ITEM.goalCancel, kind: 'command', label: 'Cancel' });
  return items;
}
