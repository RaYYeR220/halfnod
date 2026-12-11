import {
  chipsCost,
  deckCost,
  inFilter,
  isTextInput,
  keyboardCost,
  keyboardWithCompletionCost,
  linearCost,
  noisyExpected,
  pages,
  readingOrder,
  rowBands,
  rowColCost,
  viewportPage,
  type Cost,
  type El,
  type LlmRanking,
  type MacroAction,
  type Noise,
  type Op,
  type Step,
} from '@halfnod/engine';
import type { TreeService } from './trees';

/** Step lines in bench/data carry Mind2Web's action uid next to the engine's Step fields. */
export type BenchStep = Step & { actionUid?: string };

export const DECK_K = 3;
/** A macro may cover the current step and at most two more. */
export const MACRO_MAX_ACTIONS = 3;
export const MAX_LLM_CHIPS = 3;

// ---------------------------------------------------------------------------
// Candidate set and reachability

/** Every method scans the same items: elements that pass the interactive filter and have a visible box. */
export function isCandidate(el: El): boolean {
  return inFilter(el) && el.bbox[2] > 0 && el.bbox[3] > 0;
}

export function candidates(els: El[]): El[] {
  return els.filter(isCandidate);
}

export type Unreachable = 'empty_target' | 'outside_filter' | 'zero_size' | 'missing';

export interface Reach {
  /** Indices into the candidate list of the gold target(s); empty when unreachable. */
  targets: number[];
  reason: Unreachable | null;
}

export function reachability(step: Pick<Step, 'target' | 'els'>, cands: El[]): Reach {
  if (step.target.length === 0) return { targets: [], reason: 'empty_target' };
  const ids = new Set(step.target);
  const targets: number[] = [];
  cands.forEach((el, i) => {
    if (ids.has(el.id)) targets.push(i);
  });
  if (targets.length > 0) return { targets, reason: null };
  const raw = step.els.filter((el) => ids.has(el.id));
  if (raw.length === 0) return { targets, reason: 'missing' };
  if (!raw.some(inFilter)) return { targets, reason: 'outside_filter' };
  return { targets, reason: 'zero_size' };
}

/** Candidate indices in reading order (the order every scan tree and row-column scan uses). */
export function readingIndices(cands: El[]): number[] {
  const pos = new Map<El, number>(cands.map((el, i) => [el, i]));
  return readingOrder(cands).map((el) => pos.get(el) as number);
}

// ---------------------------------------------------------------------------
// Cost parts and noise

/**
 * One cost component. 'whole' parts are a single selection: a mistimed press anywhere
 * undoes and retries the whole part (the engine's noisyExpected). 'keys' parts are text
 * entry, where each character (two presses) is its own selection, so a mistimed press
 * retries one character, not the whole string.
 */
export interface Part extends Cost {
  retry: 'whole' | 'keys';
  /** Typing a value or choosing an option after the element is reached (for the time breakdown). */
  entry?: true;
}

export const NOISE_LOW: Noise = Object.freeze({ e: 0.05, undo: 2 });

export function whole(c: Cost): Part {
  return { steps: c.steps, presses: c.presses, retry: 'whole' };
}

export function keys(c: Cost): Part {
  return { steps: c.steps, presses: c.presses, retry: 'keys' };
}

export function noisyPart(p: Part, n: Noise): number {
  if (p.retry === 'whole') return noisyExpected(p, n);
  // Sum over two-press selections of noisyExpected: steps / ok + units * undo * (1 - ok) / ok.
  const ok = (1 - n.e) ** 2;
  const units = p.presses / 2;
  return p.steps / ok + (units * n.undo * (1 - ok)) / ok;
}

/** The same parts marked as text entry or option choice. */
export function asEntry(parts: Part[]): Part[] {
  return parts.map((p) => ({ ...p, entry: true }));
}

export function total(parts: Part[]): Cost {
  return parts.reduce((a, p) => ({ steps: a.steps + p.steps, presses: a.presses + p.presses }), { steps: 0, presses: 0 });
}

// ---------------------------------------------------------------------------
// Value normalisation, select options, chips and vocabularies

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

/**
 * Options of a native select are not separate elements in the data; the select's text is
 * its options' texts joined (cut at 120 characters). The value's 1-based option position is
 * estimated as words before its first occurrence / words per option (= words in the value) + 1.
 * A value that does not occur (often because the text was cut) costs the visible option count
 * + 1, the selectBaselineCost rule for an unknown value; this undercounts long lists.
 */
export function selectOptionCost(selectText: string, value: string): Cost {
  const text = rawWords(selectText);
  const v = rawWords(value);
  const per = Math.max(1, v.length);
  const o = wordOffset(text, v);
  if (o >= 0) return { steps: Math.floor(o / per) + 1, presses: 1 };
  return { steps: Math.ceil(text.length / per) + 1, presses: 1 };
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

/** Whether the value's words occur in order in the select's (option) text, i.e. it is a visible option. */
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

function stripPossessive(s: string): string {
  return s.replace(/['’]s$/u, '');
}

/**
 * Substrings of the goal that look like something to type or choose, in goal order:
 * quoted strings, dates (month + day [+ year]), numbers (any token with a digit) and runs of
 * up to three capitalised words (digits may continue a run; the goal's first word never
 * starts one, since it is almost always the verb).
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
    found.push({ at: words[i].at, text: stripPossessive(goal.slice(words[i].at, words[j - 1].at + words[j - 1].text.length)) });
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

/** Value chips for a field: the model's values for it (at most 3), then goal substrings. */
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

/** Completion vocabulary from a goal: its words, lowercased, first occurrence order. */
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

/** Completion vocabulary from the page: words of element text, label and placeholder, most frequent first. */
export function pageVocab(cands: El[]): string[] {
  const count = new Map<string, number>();
  for (const el of cands) {
    for (const raw of [el.text, el.label, el.placeholder].filter(Boolean).join(' ').split(/\s+/)) {
      const w = trimPunct(raw).toLowerCase();
      if (w) count.set(w, (count.get(w) ?? 0) + 1);
    }
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);
}

// ---------------------------------------------------------------------------
// Baselines

/** Text entry or option choice after the field is reached, for methods without predictions. */
export function baselineEntry(op: Op, value: string, el: El | undefined): Part[] {
  if (op === 'TYPE') return asEntry([keys(keyboardCost(value))]);
  if (op === 'SELECT') return asEntry([whole(selectOptionCost(el?.text ?? '', value))]);
  return [];
}

function cheapest(options: Part[][]): Part[] {
  if (options.length === 0) throw new Error('no reachable target');
  let best = options[0];
  for (const o of options) if (total(o).steps < total(best).steps) best = o;
  return best;
}

export function linearParts(step: Pick<Step, 'op' | 'value'>, cands: El[], targets: number[]): Part[] {
  return cheapest(targets.map((t) => [whole(linearCost(cands, cands[t].id)), ...baselineEntry(step.op, step.value, cands[t])]));
}

export function rowcolParts(step: Pick<Step, 'op' | 'value'>, cands: El[], targets: number[]): Part[] {
  return cheapest(targets.map((t) => [whole(rowColCost(cands, cands[t].id)), ...baselineEntry(step.op, step.value, cands[t])]));
}

/**
 * Charge for a step whose target is not a candidate, identical for every method: a
 * row-column scan to the last candidate of the target's viewport page (page 0 when the
 * target is unknown, the last page with candidates when the target's page has none), plus
 * keyboardCost(value) for TYPE or the option scan over the target's text for SELECT.
 */
export function unreachableParts(step: Pick<Step, 'op' | 'value' | 'target' | 'els'>, cands: El[]): Part[] {
  const ids = new Set(step.target);
  const raw = step.els.find((el) => ids.has(el.id));
  const parts: Part[] = [];
  if (cands.length > 0) {
    const pageList = pages(cands);
    let p = Math.min(raw ? viewportPage(raw) : 0, pageList.length - 1);
    while (p > 0 && pageList[p].length === 0) p--;
    if (pageList[p].length === 0) p = pageList.findIndex((pg) => pg.length > 0);
    const rows = rowBands(pageList[p]);
    const lastRow = rows[rows.length - 1];
    parts.push(whole(rowColCost(cands, lastRow[lastRow.length - 1].id)));
  }
  if (step.op === 'TYPE') parts.push(...asEntry([keys(keyboardCost(step.value))]));
  if (step.op === 'SELECT') parts.push(...asEntry([whole(selectOptionCost(raw?.text ?? '', step.value))]));
  return parts;
}

// ---------------------------------------------------------------------------
// Scan trees

/**
 * Steps/presses to each target in the optimal scan tree over the given candidate indices
 * (in that order, normally reading order). Targets not among the items are left out.
 */
export async function treeCostsFor(trees: TreeService, probs: number[], items: number[], targets: number[]): Promise<Map<number, Cost>> {
  const at = new Map(items.map((c, i) => [c, i]));
  const hits = targets.filter((t) => at.has(t));
  const out = new Map<number, Cost>();
  if (hits.length === 0) return out;
  const costs = await trees.costs(
    items.map((c) => probs[c]),
    hits.map((t) => at.get(t) as number),
  );
  hits.forEach((t, i) => out.set(t, costs[i]));
  return out;
}

/** Tree reach plus the given entry, cheapest over the targets. */
export async function treeParts(
  trees: TreeService,
  probs: number[],
  items: number[],
  targets: number[],
  entry: (t: number) => Part[],
): Promise<Part[]> {
  const reach = await treeCostsFor(trees, probs, items, targets);
  return cheapest([...reach.entries()].map(([t, c]) => [whole(c), ...entry(t)]));
}

/** p / Σp of MindAct scores over the candidates; missing scores count 0. */
export function mindactProbs(cands: El[], scores: Record<string, number> | undefined): number[] {
  const raw = cands.map((el) => {
    const s = scores?.[el.id];
    return typeof s === 'number' && Number.isFinite(s) && s > 0 ? s : 0;
  });
  const z = raw.reduce((a, b) => a + b, 0);
  return z > 0 ? raw.map((x) => x / z) : raw.map(() => 1 / Math.max(1, raw.length));
}

// ---------------------------------------------------------------------------
// Halfnod: entry, deck, macros

export function elementOp(el: El): Op {
  if (isTextInput(el)) return 'TYPE';
  if (el.tag.toLowerCase() === 'select') return 'SELECT';
  return 'CLICK';
}

function nameOf(el: El): string {
  const s = (el.text || el.label || el.placeholder || el.name || el.tag).replace(/\s+/g, ' ').trim();
  return s.length > 40 ? `${s.slice(0, 39)}…` : s;
}

export interface Card {
  kind: 'element' | 'macro';
  label: string;
  /** Candidate index of the element (the first action's element for a macro). */
  idx: number;
  op: Op;
  value?: string;
  actions?: MacroAction[];
}

/** An element card without a value just reaches the element; one with a value also types or chooses it. */
export function isPlainCard(c: Card): boolean {
  return c.kind === 'element' && c.value === undefined;
}

export function elementCard(cands: El[], idx: number, values: string[] | undefined): Card {
  const el = cands[idx];
  const op = elementOp(el);
  const usable = (v: string) => v.trim().length > 0 && (op !== 'SELECT' || isVisibleOption(el.text, v));
  const value = op === 'CLICK' ? undefined : values?.find(usable)?.trim();
  const name = nameOf(el);
  let label: string;
  if (op === 'TYPE') label = value !== undefined ? `Type "${value}" into ${name}` : `Type into ${name}`;
  else if (op === 'SELECT') label = value !== undefined ? `Choose "${value}" in ${name}` : `Open ${name}`;
  else label = `Click "${name}"`;
  return value === undefined ? { kind: 'element', label, idx, op } : { kind: 'element', label, idx, op, value };
}

function macroLabel(cands: El[], actions: MacroAction[]): string {
  return actions
    .map((a) => (a.op === 'CLICK' ? `click ${nameOf(cands[a.idx])}` : `${a.op === 'TYPE' ? 'type' : 'choose'} "${a.value ?? ''}"`))
    .join(', then ');
}

/** Candidate indices by probability, highest first; ties keep the lower index. */
export function rankByProb(probs: number[]): number[] {
  return probs
    .map((p, i) => [Number.isFinite(p) ? p : 0, i] as const)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .map(([, i]) => i);
}

/**
 * Deck of k cards: the k most likely elements, one card each. The model's first macro with
 * 2..3 actions is placed right after the card of its first action's element (when that card
 * is in the deck), so it can only push lower-ranked cards out.
 */
export function buildDeck(cands: El[], probs: number[], llm: Pick<LlmRanking, 'values' | 'macros'>, k: number = DECK_K): Card[] {
  const cards = rankByProb(probs)
    .slice(0, k)
    .map((i) => elementCard(cands, i, llm.values[i]));
  const macro = llm.macros.find((m) => m.actions.length >= 2 && m.actions.length <= MACRO_MAX_ACTIONS);
  if (macro) {
    const at = cards.findIndex((c) => c.idx === macro.actions[0].idx);
    if (at >= 0) {
      const label = macro.label || macroLabel(cands, macro.actions);
      const card: Card = { kind: 'macro', label, idx: macro.actions[0].idx, op: macro.actions[0].op, actions: macro.actions };
      if (macro.actions[0].value !== undefined) card.value = macro.actions[0].value;
      cards.splice(at + 1, 0, card);
    }
  }
  return cards.slice(0, k);
}

/** What a later step needs to check a macro action against it. */
export interface GoldStep {
  op: Op;
  value: string;
  cands: El[];
  reach: Reach;
}

export const SAME_BOX_PX = 10;

/**
 * Whether two snapshots show the same element. Mind2Web snapshots every step anew and
 * element ids change between steps, so identity is: same tag, text and attributes, and the
 * same box within SAME_BOX_PX on every side.
 */
export function sameElement(a: El, b: El): boolean {
  const attrs = (e: El) => [e.tag, e.text, e.role ?? '', e.label ?? '', e.placeholder ?? '', e.name ?? '', e.inputType ?? '', e.href ?? ''];
  const x = attrs(a);
  const y = attrs(b);
  return x.every((v, i) => v === y[i]) && a.bbox.every((v, i) => Math.abs(v - b.bbox[i]) <= SAME_BOX_PX);
}

function actionMatches(a: MacroAction, el: El, gold: GoldStep, first: boolean, idx: number): boolean {
  if (gold.reach.reason !== null || a.op !== gold.op) return false;
  if (a.op !== 'CLICK' && normValue(a.value) !== normValue(gold.value)) return false;
  if (first) return gold.reach.targets.includes(idx);
  // A later step's target must be this same element, still on the page in that step's snapshot.
  return gold.reach.targets.some((t) => sameElement(gold.cands[t], el));
}

/** Number of gold steps (from `at`) the macro's actions reproduce exactly, or 0 if any action differs. */
export function macroCovers(actions: MacroAction[], cands: El[], steps: GoldStep[], at: number): number {
  if (actions.length < 1 || actions.length > MACRO_MAX_ACTIONS || at + actions.length > steps.length) return 0;
  for (let j = 0; j < actions.length; j++) {
    const a = actions[j];
    if (!actionMatches(a, cands[a.idx], steps[at + j], j === 0, a.idx)) return 0;
  }
  return actions.length;
}

export interface EntryContext {
  op: Op;
  value: string;
  /** The target element as reached. */
  el: El;
  chips: string[];
  vocab: string[];
}

/** Value chips, then the completion keyboard (TYPE) or the option list (SELECT). */
export function halfnodEntry(ctx: EntryContext): Part[] {
  if (ctx.op === 'CLICK') return [];
  const fallback = ctx.op === 'TYPE' ? keyboardWithCompletionCost(ctx.value, ctx.vocab) : selectOptionCost(ctx.el.text, ctx.value);
  const c = chipsCost(ctx.chips, ctx.value, fallback);
  if (c.presses === 1) return asEntry([whole(c)]);
  // A miss: the "more" chip is one selection, then the fallback entry.
  return asEntry([whole({ steps: c.steps - fallback.steps, presses: 1 }), ctx.op === 'TYPE' ? keys(fallback) : whole(fallback)]);
}

export interface HalfnodInput {
  op: Op;
  value: string;
  cands: El[];
  reach: Reach;
  /** Candidate indices in reading order. */
  order: number[];
  probs: number[];
  llm: Pick<LlmRanking, 'values' | 'macros'>;
  goal: string | null;
  vocab: string[];
}

function entryFor(inp: HalfnodInput, t: number): Part[] {
  const el = inp.cands[t];
  let chips = chipsFor(inp.llm.values[t], inp.goal);
  // A select's chips are only values that are among its options (as far as its text shows them).
  if (inp.op === 'SELECT') chips = chips.filter((c) => isVisibleOption(el.text, c));
  return halfnodEntry({ op: inp.op, value: inp.value, el, chips, vocab: inp.vocab });
}

/** Halfnod tree UI: the optimal scan tree over blended probabilities, then chips/keyboard for entry. */
export function halfnodTreeParts(inp: HalfnodInput, trees: TreeService): Promise<Part[]> {
  return treeParts(trees, inp.probs, inp.order, inp.reach.targets, (t) => entryFor(inp, t));
}

export interface DeckOutcome {
  parts: Part[];
  /** 1-based deck position that resolved the step, or null for the fallback tree. */
  deckPos: number | null;
  /** 'tree': no deck was shown (gated UI), the step went straight to the scan tree. */
  via: 'macro' | 'value-card' | 'card' | 'fallback' | 'tree';
  /** Later steps of the task a matching macro completes (0 when none). */
  covers: number;
  /** Cards shown (gated UI only). */
  shown?: number;
}

/**
 * Halfnod deck UI. A matching macro is taken (it costs its position and completes the next
 * steps it reproduces). Otherwise the first card for the target: a card with the exact gold
 * value costs its position alone; a plain card costs its position plus chips/keyboard. A card
 * with a wrong value cannot be used. Failing that: k + 1 ("Something else") + the optimal tree
 * over the candidates not already offered by plain cards, then chips/keyboard.
 */
export async function halfnodDeckOutcome(
  inp: HalfnodInput,
  deck: Card[],
  gold: GoldStep[],
  at: number,
  trees: TreeService,
): Promise<DeckOutcome> {
  for (let p = 0; p < deck.length; p++) {
    const c = deck[p];
    if (c.kind !== 'macro' || !c.actions) continue;
    const n = macroCovers(c.actions, inp.cands, gold, at);
    if (n > 0) return { parts: [whole({ steps: p + 1, presses: 1 })], deckPos: p + 1, via: 'macro', covers: n - 1 };
  }
  const targets = new Set(inp.reach.targets);
  for (let p = 0; p < deck.length; p++) {
    const c = deck[p];
    if (c.kind !== 'element' || !targets.has(c.idx)) continue;
    if (c.value !== undefined) {
      if (inp.op !== 'CLICK' && normValue(c.value) === normValue(inp.value)) {
        return { parts: [whole({ steps: p + 1, presses: 1 })], deckPos: p + 1, via: 'value-card', covers: 0 };
      }
      continue;
    }
    return { parts: [whole({ steps: p + 1, presses: 1 }), ...entryFor(inp, c.idx)], deckPos: p + 1, via: 'card', covers: 0 };
  }
  const offered = new Set(deck.filter(isPlainCard).map((c) => c.idx));
  const rest = inp.order.filter((c) => !offered.has(c));
  const reach = await treeCostsFor(trees, inp.probs, rest, inp.reach.targets);
  const deckIds = deck.map((_, p) => `card-${p}`);
  const parts = cheapest([...reach.entries()].map(([t, c]) => [whole(deckCost(deckIds, '', c)), ...entryFor(inp, t)]));
  return { parts, deckPos: null, via: 'fallback', covers: 0 };
}

// ---------------------------------------------------------------------------
// Gated deck

/** Taus tried for the gated deck; the one used is chosen on test_task full goal and then frozen. */
export const GATE_TAUS: readonly number[] = [0.2, 0.3, 0.4, 0.5, 0.6];

/**
 * How a gated deck treats value cards: 'always' shows them whatever their probability (the
 * gated deck as specified); 'tau' gates them like any other card (an ablation).
 */
export type ValueRule = 'always' | 'tau';
export const VALUE_RULES: readonly ValueRule[] = ['always', 'tau'];

/** A card that types or chooses an exact value (an element card with a value, or a macro whose first action has one). */
export function isValueCard(c: Card): boolean {
  return c.value !== undefined;
}

/**
 * The cards a gated deck shows, in deck order: any card whose element has a blended
 * probability of at least tau, and (rule 'always') every value card.
 */
export function gateDeck(deck: Card[], probs: number[], tau: number, rule: ValueRule = 'always'): Card[] {
  return deck.filter((c) => (rule === 'always' && isValueCard(c)) || (probs[c.idx] ?? 0) >= tau);
}

/**
 * Gated deck UI: the deck with only the cards that clear tau; when none does, no deck is
 * shown and the step goes straight to the optimal tree (no "Something else" to pass).
 */
export async function halfnodGatedOutcome(
  inp: HalfnodInput,
  deck: Card[],
  tau: number,
  gold: GoldStep[],
  at: number,
  trees: TreeService,
  rule: ValueRule = 'always',
): Promise<DeckOutcome> {
  const shown = gateDeck(deck, inp.probs, tau, rule);
  if (shown.length === 0) return { parts: await halfnodTreeParts(inp, trees), deckPos: null, via: 'tree', covers: 0, shown: 0 };
  return { ...(await halfnodDeckOutcome(inp, shown, gold, at, trees)), shown: shown.length };
}
