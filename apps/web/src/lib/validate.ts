import type { BBox, El } from '@halfnod/engine';

export const MAX_BODY_CHARS = 100_000;
export const MAX_CANDS = 80;
export const TEXT_MAX = 60;
export const GOAL_MAX = 300;
export const PREV_MAX = 50;
export const PREV_ITEM_MAX = 200;
export const ATTR_MAX = 200;
export const HOST_MAX = 253;

export interface RankCand {
  idx: number;
  el: El;
}

export interface RankBody {
  goal: string | null;
  prev: string[];
  cands: RankCand[];
  host: string;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

class Invalid extends Error {}

function fail(detail: string): never {
  throw new Invalid(detail);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown, max: number, where: string): string {
  if (typeof v !== 'string') fail(`${where} must be a string`);
  if (v.length > max) fail(`${where} is longer than ${max} characters`);
  return v;
}

function optStr(v: unknown, max: number, where: string): string | undefined {
  return v === undefined || v === null ? undefined : str(v, max, where);
}

function element(v: unknown, where: string): El {
  if (!isRecord(v)) fail(`${where} must be an object`);
  const bbox = v.bbox;
  if (!Array.isArray(bbox) || bbox.length !== 4 || !bbox.every((x) => typeof x === 'number' && Number.isFinite(x))) {
    fail(`${where}.bbox must be four finite numbers`);
  }
  if (v.clickable !== undefined && typeof v.clickable !== 'boolean') fail(`${where}.clickable must be a boolean`);
  // Only the fields the prompt uses are kept; href and anything else the client sends is dropped.
  const el: El = {
    id: str(v.id, ATTR_MAX, `${where}.id`),
    tag: str(v.tag, ATTR_MAX, `${where}.tag`),
    text: str(v.text, TEXT_MAX, `${where}.text`),
    bbox: bbox as BBox,
    clickable: v.clickable === true,
  };
  for (const k of ['role', 'label', 'placeholder', 'inputType', 'name'] as const) {
    const s = optStr(v[k], ATTR_MAX, `${where}.${k}`);
    if (s !== undefined) el[k] = s;
  }
  return el;
}

/** Validates a /api/rank body and rebuilds it from the allowed fields only. */
export function checkRankBody(v: unknown): Checked<RankBody> {
  try {
    if (!isRecord(v)) fail('body must be a JSON object');
    const goal = v.goal === null ? null : str(v.goal, GOAL_MAX, 'goal');
    if (!Array.isArray(v.prev)) fail('prev must be a list of strings');
    if (v.prev.length > PREV_MAX) fail(`prev has more than ${PREV_MAX} items`);
    const prev = v.prev.map((p, i) => str(p, PREV_ITEM_MAX, `prev[${i}]`));
    const host = v.host === undefined ? '' : str(v.host, HOST_MAX, 'host');
    if (!Array.isArray(v.cands) || v.cands.length === 0) fail('cands must be a non-empty list');
    if (v.cands.length > MAX_CANDS) fail(`cands has more than ${MAX_CANDS} items`);
    const seen = new Set<number>();
    const cands = v.cands.map((c, i): RankCand => {
      if (!isRecord(c)) fail(`cands[${i}] must be an object`);
      const idx = c.idx;
      if (typeof idx !== 'number' || !Number.isSafeInteger(idx) || idx < 0) fail(`cands[${i}].idx must be a non-negative integer`);
      if (seen.has(idx)) fail(`cands[${i}].idx repeats ${idx}`);
      seen.add(idx);
      return { idx, el: element(c.el, `cands[${i}].el`) };
    });
    return { ok: true, value: { goal, prev, cands, host } };
  } catch (e) {
    if (e instanceof Invalid) return { ok: false, detail: e.message };
    throw e;
  }
}

/** Reads a JSON body with a size cap. */
export async function readJson(req: Request, maxChars: number = MAX_BODY_CHARS): Promise<{ ok: true; value: unknown } | { ok: false; detail: string }> {
  const raw = await req.text();
  if (raw.length > maxChars) return { ok: false, detail: `body is larger than ${maxChars} characters` };
  try {
    return { ok: true, value: JSON.parse(raw) as unknown };
  } catch {
    return { ok: false, detail: 'body is not valid JSON' };
  }
}
