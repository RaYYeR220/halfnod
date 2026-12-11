import { readingOrder, viewportPage } from '../order';
import { DEFAULT_VIEWPORT, type El, type Step, type Viewport } from '../types';
import { bm25, normText, parsePrev, tokens } from './text';

export const FEATURE_NAMES: readonly string[] = [
  'tag_a',
  'tag_button',
  'tag_input',
  'tag_select',
  'tag_textarea',
  'tag_option',
  'tag_other',
  'has_role',
  'clickable',
  'log_area',
  'y_rel',
  'x_rel',
  'first_viewport',
  'text_len_bucket',
  'has_label',
  'goal_bm25',
  'goal_bm25_rel',
  'goal_overlap',
  'goal_fresh_bm25_rel',
  'prev_used',
  'prev_value_match',
  'near_last',
  'after_entry_submit',
  'action_word',
  'first_step_top',
  'input_goal_value',
  'order_rank',
];

const TAGS = ['a', 'button', 'input', 'select', 'textarea', 'option'];
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'submit', 'button', 'hidden', 'image', 'reset', 'file', 'range', 'color']);
const TEXT_ROLES = new Set(['combobox', 'textbox', 'searchbox']);
const ACTION_WORDS = new Set([
  'search', 'submit', 'go', 'find', 'continue', 'next', 'apply', 'done', 'book', 'checkout',
  'add', 'reserve', 'select', 'update', 'confirm', 'save', 'buy', 'cart', 'proceed', 'ok',
]);
const NEAR_PX = 300;
const TOP_PX = 200;

function isSubmitLike(el: El): boolean {
  return el.inputType === 'submit' || el.tag.toLowerCase() === 'button' || (el.role ?? '').toLowerCase() === 'button';
}

function centre(el: El): [number, number] {
  const [x, y, w, h] = el.bbox;
  return [x + Math.max(0, w) / 2, y + Math.max(0, h) / 2];
}

function maxOf(xs: number[]): number {
  return xs.reduce((m, s) => (s > m ? s : m), 0);
}

export function isTextInput(el: El): boolean {
  if (el.tag === 'textarea') return true;
  if (el.tag === 'input') return !NON_TEXT_INPUTS.has((el.inputType ?? 'text').toLowerCase());
  return TEXT_ROLES.has((el.role ?? '').toLowerCase());
}

/** Text an element is known by: visible text plus label, placeholder and name. */
export function elementDoc(el: El): string {
  return [el.text, el.label, el.placeholder, el.name].filter(Boolean).join(' ');
}

/** Quoted strings, digits or capitalised words after the first: something to type or pick. */
export function goalHasValue(goal: string): boolean {
  if (/["“'‘][^"”'’]+["”'’]/u.test(goal) || /\p{N}/u.test(goal)) return true;
  const words = goal.trim().split(/\s+/).slice(1);
  return words.some((w) => /^\p{Lu}/u.test(w));
}

function textBucket(text: string): number {
  const n = text.length;
  if (n === 0) return 0;
  if (n <= 10) return 1 / 3;
  if (n <= 40) return 2 / 3;
  return 1;
}

/** One feature row per element, columns in FEATURE_NAMES order. goal = null gives goal-free features. */
export function featurize(step: Pick<Step, 'els' | 'prev'>, goal: string | null, vp: Viewport = DEFAULT_VIEWPORT): number[][] {
  const els = step.els;
  const n = els.length;
  if (n === 0) return [];

  const docs = els.map((el) => tokens(elementDoc(el)));
  const goalTokens = goal ? tokens(goal) : [];
  const goalSet = new Set(goalTokens);
  const zeros = new Array<number>(n).fill(0);
  const scores = goal ? bm25(docs, goalTokens) : zeros;
  const maxScore = maxOf(scores);
  const valueGoal = goal ? goalHasValue(goal) : false;

  const prev = step.prev.map(parsePrev).filter((p) => p !== null);
  const usedTexts = new Set(prev.map((p) => normText(p.text)).filter((t) => t.length > 0));
  const lastValue = [...prev].reverse().find((p) => (p.op === 'TYPE' || p.op === 'SELECT') && p.value)?.value ?? '';
  const valueTokens = [...new Set(tokens(lastValue))];
  const last = prev.length > 0 ? prev[prev.length - 1] : null;
  const afterEntry = last !== null && (last.op === 'TYPE' || last.op === 'SELECT');

  const seen = new Set(prev.flatMap((p) => tokens(`${p.text} ${p.value}`)));
  const fresh = goalTokens.filter((t) => !seen.has(t));
  const freshScores = goal && fresh.length > 0 ? bm25(docs, fresh) : zeros;
  const maxFresh = maxOf(freshScores);

  const lastText = normText(last?.text);
  const anchor = lastText
    ? els.find((el) => [el.text, el.label, el.placeholder].some((t) => normText(t) === lastText))
    : undefined;
  const anchorAt = anchor ? centre(anchor) : null;

  const rank = new Map<El, number>();
  readingOrder(els).forEach((el, i) => rank.set(el, i));

  return els.map((el, i) => {
    const tag = el.tag.toLowerCase();
    const [x, y, w, h] = el.bbox;
    const doc = docs[i];
    const docSet = new Set(doc);
    let overlap = 0;
    if (goal && docSet.size > 0) {
      let hit = 0;
      for (const t of docSet) if (goalSet.has(t)) hit++;
      overlap = hit / docSet.size;
    }
    let valueMatch = 0;
    if (valueTokens.length > 0) {
      let hit = 0;
      for (const t of valueTokens) if (docSet.has(t)) hit++;
      valueMatch = hit / valueTokens.length;
    }
    const used = [el.text, el.label, el.placeholder].some((t) => {
      const s = normText(t);
      return s.length > 0 && usedTexts.has(s);
    });
    let near = 0;
    if (anchorAt) {
      const [cx, cy] = centre(el);
      near = Math.exp(-Math.hypot(cx - anchorAt[0], cy - anchorAt[1]) / NEAR_PX);
    }
    let actionWord = 0;
    for (const t of docSet) if (ACTION_WORDS.has(t)) actionWord = 1;

    const row: number[] = TAGS.map((t) => (tag === t ? 1 : 0));
    row.push(TAGS.includes(tag) ? 0 : 1);
    row.push(
      el.role ? 1 : 0,
      el.clickable ? 1 : 0,
      Math.log1p(Math.max(0, w) * Math.max(0, h)) / 10,
      Math.min(Math.max(y, 0) / vp.h, 10),
      Math.min(Math.max(x / vp.w, 0), 2),
      viewportPage(el, vp) === 0 ? 1 : 0,
      textBucket(el.text),
      el.label || el.placeholder ? 1 : 0,
      scores[i] / 10,
      maxScore > 0 ? scores[i] / maxScore : 0,
      overlap,
      maxFresh > 0 ? freshScores[i] / maxFresh : 0,
      used ? 1 : 0,
      valueMatch,
      near,
      afterEntry && isSubmitLike(el) ? 1 : 0,
      actionWord,
      prev.length === 0 && y < TOP_PX ? 1 : 0,
      valueGoal && isTextInput(el) ? 1 : 0,
      (rank.get(el) ?? i) / n,
    );
    return row;
  });
}
