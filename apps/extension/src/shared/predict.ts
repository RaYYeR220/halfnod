import {
  BLEND_WITH_GOAL,
  BLEND_WITHOUT_GOAL,
  GOAL_WEIGHTS,
  LLM_TOP_K,
  NOGOAL_WEIGHTS,
  blendProbs,
  featureProbs,
  inFilter,
  llmCandidates,
  parseRanking,
  type El,
  type LlmRanking,
  type Viewport,
} from '@halfnod/engine';
import type { RankBody, RankReply } from './messages';

const SENT_TEXT_MAX = 60;
const SENT_NAME_MAX = 40;
const SENT_PREV_MAX = 10;
const SENT_PREV_LEN = 160;

/** Feature-ranker probabilities over all harvested elements; elements outside the filter get 0. */
export function localPredict(h: { els: El[] }, goal: string | null, prev: string[], vp?: Viewport): { probs: number[] } {
  const keep: number[] = [];
  h.els.forEach((el, i) => {
    if (inFilter(el)) keep.push(i);
  });
  const probs = new Array<number>(h.els.length).fill(0);
  if (keep.length === 0) return { probs };
  const g = goal?.trim() ? goal.trim() : null;
  const sub = featureProbs({ els: keep.map((i) => h.els[i]), prev }, g, g ? GOAL_WEIGHTS : NOGOAL_WEIGHTS, vp);
  keep.forEach((i, j) => (probs[i] = sub[j]));
  return { probs };
}

function clip(s: string | undefined, max: number): string | undefined {
  if (!s) return undefined;
  const t = s.replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max) : t;
}

/** The element as it may leave the browser: short texts, no link, nothing typed. */
function compact(el: El): El {
  const out: El = { id: el.id, tag: el.tag, text: clip(el.text, SENT_TEXT_MAX) ?? '', bbox: el.bbox, clickable: el.clickable };
  const role = clip(el.role, SENT_NAME_MAX);
  const label = clip(el.label, SENT_TEXT_MAX);
  const placeholder = clip(el.placeholder, SENT_TEXT_MAX);
  const inputType = clip(el.inputType, 20);
  const name = clip(el.name, SENT_NAME_MAX);
  if (role) out.role = role;
  if (label) out.label = label;
  if (placeholder) out.placeholder = placeholder;
  if (inputType) out.inputType = inputType;
  if (name) out.name = name;
  return out;
}

/** Request body for /api/rank: the k most likely elements (reading order), compacted. */
export function rankBody(h: { els: El[] }, probs: number[], goal: string | null, prev: string[], host: string, k: number = LLM_TOP_K): RankBody {
  const cands = llmCandidates({ els: h.els }, probs, k)
    .filter(({ idx }) => probs[idx] > 0)
    .map(({ idx, el }) => ({ idx, el: compact(el) }));
  return {
    goal: goal?.trim() ? goal.trim() : null,
    prev: prev.slice(-SENT_PREV_MAX).map((p) => (p.length > SENT_PREV_LEN ? p.slice(0, SENT_PREV_LEN) : p)),
    cands,
    host,
  };
}

/** A ranking from the API, checked: only indices that were sent, through the engine's own parser. */
export function readRanking(json: unknown, sent: readonly number[]): LlmRanking | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const j = json as Record<string, unknown>;
  if (j.status !== undefined && j.status !== 'ok') return null;
  const order = Array.isArray(j.order) ? j.order : Array.isArray(j.ranking) ? j.ranking : null;
  if (!order || sent.length === 0) return null;
  const n = Math.max(...sent) + 1;
  const text = JSON.stringify({ ranking: order, probs: j.probs, values: j.values, macros: j.macros });
  const r = parseRanking(text, n, new Set(sent));
  return r.status === 'ok' ? r : null;
}

/** Asks the ranking API (through the background worker); null on any failure, which means "use local". */
export async function remotePredict(body: RankBody, send: (body: RankBody) => Promise<RankReply | null>): Promise<LlmRanking | null> {
  if (body.cands.length === 0) return null;
  try {
    const reply = await send(body);
    return reply && reply.ok ? reply.ranking : null;
  } catch {
    return null;
  }
}

/** Local probabilities with the model's ranking mixed in (engine blend weights). */
export function blend(local: number[], llm: LlmRanking | null, goal: string | null): number[] {
  if (!llm || llm.status !== 'ok' || llm.order.length === 0) return local;
  return blendProbs(local, llm, goal?.trim() ? BLEND_WITH_GOAL : BLEND_WITHOUT_GOAL);
}
