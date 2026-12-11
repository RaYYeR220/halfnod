import { readingOrder } from '../order';
import type { El, Op, Step } from '../types';

export interface LlmRequest {
  system: string;
  user: string;
}

export type Transport = (req: LlmRequest) => Promise<{ text: string; ms: number; usd: number }>;

export type LlmStatus = 'ok' | 'malformed' | 'timeout' | 'error';

export interface MacroAction {
  idx: number;
  op: Op;
  value?: string;
}

export interface Macro {
  label: string;
  actions: MacroAction[];
}

export interface LlmRanking {
  order: number[];
  probs: number[];
  values: Record<number, string[]>;
  macros: Macro[];
  status: LlmStatus;
}

export interface LlmResult {
  probs: number[];
  llm: LlmRanking;
  ms: number;
  usd: number;
}

export const LLM_TOP_K = 60;
export const BLEND_WITH_GOAL = 0.6;
export const BLEND_WITHOUT_GOAL = 0.35;

const MAX_RANKED = 10;
const MAX_VALUES = 3;
const MAX_MACROS = 3;
const MAX_PREV = 10;
const TEXT_MAX = 60;
const ATTR_MAX = 40;
const OPS: readonly Op[] = ['CLICK', 'TYPE', 'SELECT'];

const SYSTEM = `You help a person who operates web pages with a single switch. Predict which on-page element they will act on next.
You get their goal (or "unknown"), the actions already taken on this task, and candidate elements, one per line: idx|tag|text|attributes|y (y is pixels from the top of the page).
Reply with one JSON object and nothing else:
{"ranking":[idx,...],"probs":[p,...],"values":{"idx":["v1","v2","v3"]},"macros":[{"label":"...","actions":[{"idx":12,"op":"TYPE","value":"..."},{"idx":13,"op":"CLICK"}]}]}
ranking: up to ${MAX_RANKED} idx from the list, the most likely next element first.
probs: your probability for each ranked idx, same order, summing to at most 1.
values: for text fields or selects in your ranking, up to ${MAX_VALUES} likely values to type or choose, best first.
macros: at most 2 short sequences of next actions (for example type a value, then click search); leave the list empty when unsure. op is CLICK, TYPE or SELECT.
If the goal is unknown, infer the most likely next action from the page and the previous actions.`;

function clean(s: string | undefined, max: number): string {
  const t = (s ?? '').replace(/[|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function candidateLine(idx: number, el: El): string {
  const attrs = [
    ['role', el.role],
    ['label', el.label],
    ['placeholder', el.placeholder],
    ['type', el.inputType],
    ['name', el.name],
  ]
    .map(([k, v]) => [k, clean(v, ATTR_MAX)])
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}=${v}`)
    .join(' ');
  return `${idx}|${clean(el.tag, 20)}|${clean(el.text, TEXT_MAX)}|${attrs}|y=${Math.round(el.bbox[1])}`;
}

/** Candidates are listed in the order given; callers pass them in reading order. */
export function buildPrompt(goal: string | null, prev: string[], cands: { idx: number; el: El }[]): LlmRequest {
  const recent = prev.slice(-MAX_PREV);
  const offset = prev.length - recent.length;
  const history = recent.length
    ? `Previous actions:\n${recent.map((a, i) => `${offset + i + 1}. ${a}`).join('\n')}`
    : 'Previous actions: none';
  const lines = cands.map(({ idx, el }) => candidateLine(idx, el)).join('\n');
  const user = `Goal: ${goal?.trim() || 'unknown'}\n${history}\nElements:\n${lines}`;
  return { system: SYSTEM, user };
}

function emptyRanking(status: LlmStatus): LlmRanking {
  return { order: [], probs: [], values: {}, macros: [], status };
}

function balancedObjects(text: string): string[] {
  const out: string[] = [];
  for (let start = text.indexOf('{'); start >= 0 && out.length < 20; start = text.indexOf('{', start + 1)) {
    let depth = 0;
    let inStr = false;
    for (let i = start; i < text.length; i++) {
      const c = text[i];
      if (inStr) {
        if (c === '\\') i++;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === '{') depth++;
      else if (c === '}' && --depth === 0) {
        out.push(text.slice(start, i + 1));
        break;
      }
    }
  }
  return out;
}

function extractObject(text: string): Record<string, unknown> | null {
  for (const chunk of balancedObjects(text)) {
    try {
      const v: unknown = JSON.parse(chunk);
      if (v && typeof v === 'object' && !Array.isArray(v) && 'ranking' in v) return v as Record<string, unknown>;
    } catch {
      // try the next candidate
    }
  }
  const arr = (key: string): unknown[] | undefined => {
    const m = new RegExp(`"${key}"\\s*:\\s*\\[([^\\]]*)\\]`).exec(text);
    if (!m) return undefined;
    try {
      const v: unknown = JSON.parse(`[${m[1]}]`);
      return Array.isArray(v) ? v : undefined;
    } catch {
      return undefined;
    }
  };
  const ranking = arr('ranking');
  return ranking ? { ranking, probs: arr('probs') } : null;
}

function asIndex(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\s*\d+\s*$/.test(v)) return Number(v);
  return null;
}

function defaultProbs(k: number): number[] {
  const raw = Array.from({ length: k }, (_, r) => 1 / (r + 1));
  const z = raw.reduce((s, x) => s + x, 0);
  return raw.map((x) => (0.8 * x) / z);
}

/**
 * Tolerant reading of the model reply: strips reasoning blocks and fences, takes the first
 * JSON object with a ranking, and drops indices outside 0..n-1 (or outside allowed).
 */
export function parseRanking(text: string, n: number, allowed?: ReadonlySet<number>): LlmRanking {
  const stripped = text.replace(/<think>[\s\S]*?<\/think>/gi, ' ');
  const obj = extractObject(stripped);
  if (!obj || !Array.isArray(obj.ranking)) return emptyRanking('malformed');

  const known = (i: number | null): i is number => i !== null && i >= 0 && i < n && (!allowed || allowed.has(i));
  const rawProbs = Array.isArray(obj.probs) ? obj.probs : null;
  const probsUsable =
    rawProbs !== null &&
    rawProbs.length === obj.ranking.length &&
    rawProbs.every((p) => typeof p === 'number' && Number.isFinite(p) && p >= 0);

  const order: number[] = [];
  const given: number[] = [];
  obj.ranking.forEach((v, r) => {
    const idx = asIndex(v);
    if (!known(idx) || order.includes(idx) || order.length >= MAX_RANKED) return;
    order.push(idx);
    given.push(probsUsable ? Math.min(1, rawProbs[r] as number) : 0);
  });
  if (order.length === 0) return emptyRanking('malformed');
  const probs = probsUsable ? given : defaultProbs(order.length);

  const values: Record<number, string[]> = {};
  if (obj.values && typeof obj.values === 'object' && !Array.isArray(obj.values)) {
    for (const [key, list] of Object.entries(obj.values as Record<string, unknown>)) {
      const idx = asIndex(key);
      if (!known(idx) || !Array.isArray(list)) continue;
      const vs = list
        .filter((x) => typeof x === 'string' || typeof x === 'number')
        .map((x) => String(x).trim())
        .filter((x) => x.length > 0)
        .slice(0, MAX_VALUES);
      if (vs.length > 0) values[idx] = vs;
    }
  }

  const macros: Macro[] = [];
  if (Array.isArray(obj.macros)) {
    for (const m of obj.macros) {
      if (!m || typeof m !== 'object' || macros.length >= MAX_MACROS) continue;
      const { label, actions } = m as { label?: unknown; actions?: unknown };
      if (!Array.isArray(actions)) continue;
      const acts: MacroAction[] = [];
      for (const a of actions) {
        if (!a || typeof a !== 'object') continue;
        const { idx: rawIdx, op: rawOp, value } = a as { idx?: unknown; op?: unknown; value?: unknown };
        const idx = asIndex(rawIdx);
        const op = typeof rawOp === 'string' ? rawOp.trim().toUpperCase() : '';
        if (!known(idx) || !OPS.includes(op as Op)) continue;
        const act: MacroAction = { idx, op: op as Op };
        if (op !== 'CLICK' && (typeof value === 'string' || typeof value === 'number')) act.value = String(value);
        acts.push(act);
      }
      if (acts.length > 0) macros.push({ label: typeof label === 'string' ? label.trim() : '', actions: acts });
    }
  }

  return { order, probs, values, macros, status: 'ok' };
}

function normalised(p: number[]): number[] {
  const clean = p.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const z = clean.reduce((s, x) => s + x, 0);
  return z > 0 ? clean.map((x) => x / z) : clean.map(() => 1 / clean.length);
}

/**
 * p = (1 - w)·base + w·llmDist. llmDist gives each ranked idx its model probability
 * (scaled down if they sum above 1) and spreads the leftover mass over the rest by base.
 */
export function blendProbs(base: number[], llm: Pick<LlmRanking, 'order' | 'probs'>, w: number): number[] {
  const n = base.length;
  if (n === 0) return [];
  const b = normalised(base);
  const dist = new Array<number>(n).fill(0);
  const given = llm.order.map((_, r) => {
    const p = llm.probs[r];
    return Number.isFinite(p) && p > 0 ? p : 0;
  });
  const total = given.reduce((s, x) => s + x, 0);
  const scale = total > 1 ? 1 / total : 1;
  llm.order.forEach((idx, r) => (dist[idx] = given[r] * scale));

  const listed = new Set(llm.order);
  const left = Math.max(0, 1 - total * scale);
  if (left > 0) {
    const rest: number[] = [];
    for (let i = 0; i < n; i++) if (!listed.has(i)) rest.push(i);
    const restMass = rest.reduce((s, i) => s + b[i], 0);
    if (restMass > 0) for (const i of rest) dist[i] = (left * b[i]) / restMass;
    else if (rest.length > 0) for (const i of rest) dist[i] = left / rest.length;
    else if (total > 0) for (const i of llm.order) dist[i] /= total * scale;
  }
  return normalised(b.map((x, i) => (1 - w) * x + w * dist[i]));
}

function isTimeout(e: unknown): boolean {
  const name = e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '';
  return name === 'TimeoutError' || name === 'AbortError';
}

function topK(base: number[], k: number): number[] {
  return base
    .map((p, i) => [Number.isFinite(p) ? p : 0, i] as const)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1])
    .slice(0, Math.max(0, k))
    .map(([, i]) => i);
}

/** The k most likely elements under base, in reading order, as the prompt lists them. */
export function llmCandidates(step: Pick<Step, 'els'>, base: number[], k: number = LLM_TOP_K): { idx: number; el: El }[] {
  const chosen = topK(base, k);
  const indexOf = new Map<El, number>(chosen.map((i) => [step.els[i], i]));
  return readingOrder(chosen.map((i) => step.els[i])).map((el) => ({ idx: indexOf.get(el) as number, el }));
}

/**
 * Asks the model about the k most likely elements under base and blends its answer in.
 * Any failure (transport error, timeout, unusable reply) returns base itself.
 */
export async function llmRank(
  goal: string | null,
  step: Pick<Step, 'els' | 'prev'>,
  base: number[],
  t: Transport,
  k: number = LLM_TOP_K,
): Promise<LlmResult> {
  const els = step.els;
  if (base.length !== els.length) throw new RangeError(`base has ${base.length} probabilities for ${els.length} elements`);
  if (els.length === 0) return { probs: base, llm: emptyRanking('error'), ms: 0, usd: 0 };

  const cands = llmCandidates(step, base, k);
  const chosen = cands.map((c) => c.idx);

  let reply: Awaited<ReturnType<Transport>>;
  try {
    reply = await t(buildPrompt(goal, step.prev, cands));
  } catch (e) {
    return { probs: base, llm: emptyRanking(isTimeout(e) ? 'timeout' : 'error'), ms: 0, usd: 0 };
  }
  const llm = parseRanking(reply.text, els.length, new Set(chosen));
  if (llm.status !== 'ok') return { probs: base, llm, ms: reply.ms, usd: reply.usd };
  const w = goal ? BLEND_WITH_GOAL : BLEND_WITHOUT_GOAL;
  return { probs: blendProbs(base, llm, w), llm, ms: reply.ms, usd: reply.usd };
}
