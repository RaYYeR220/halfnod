import { buildPrompt, parseRanking, type LlmRanking, type LlmStatus } from '@halfnod/engine';
import { forbiddenOrigin, json, preflight } from '../../../lib/cors';
import { addSpend, clientIp, dailyCap, overBudget, rateLimit, secondsToUtcMidnight } from '../../../lib/limits';
import { getKV } from '../../../lib/store';
import { checkRankBody, readJson } from '../../../lib/validate';
import { modelFromEnv, veniceTransport, worstCaseUsd } from '../../../lib/venice';

export const maxDuration = 30;

function emptyRanking(status: LlmStatus): LlmRanking {
  return { order: [], probs: [], values: {}, macros: [], status };
}

function failureStatus(e: unknown): LlmStatus {
  const name = e && typeof e === 'object' && 'name' in e ? String(e.name) : '';
  return name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'error';
}

/** Counts, latency and cost only: nothing from the page, the goal or the host. */
function logLine(fields: Record<string, string | number>): void {
  console.info(JSON.stringify({ route: 'rank', ...fields }));
}

export function OPTIONS(req: Request): Response {
  return preflight(req);
}

export async function POST(req: Request): Promise<Response> {
  if (forbiddenOrigin(req)) return json({ error: 'origin' }, 403, req);
  try {
    const kv = getKV();
    const now = Date.now();

    const rate = await rateLimit(kv, clientIp(req), now);
    if (rate.limited) {
      logLine({ refused: 'rate' });
      return json({ error: 'rate' }, 429, req, { 'Retry-After': String(rate.retryAfter) });
    }

    const raw = await readJson(req);
    if (!raw.ok) return json({ error: 'invalid', detail: raw.detail }, 400, req);
    const body = checkRankBody(raw.value);
    if (!body.ok) return json({ error: 'invalid', detail: body.detail }, 400, req);
    const { goal, prev, cands } = body.value;

    if (await overBudget(kv, dailyCap(), now)) {
      logLine({ refused: 'budget' });
      return json({ error: 'budget' }, 429, req, { 'Retry-After': String(secondsToUtcMidnight(now)) });
    }

    const apiKey = process.env.VENICE_API_KEY?.trim();
    if (!apiKey) return json({ error: 'unconfigured' }, 503, req);
    const model = modelFromEnv();

    const prompt = buildPrompt(goal, prev, cands);
    const allowed = new Set(cands.map((c) => c.idx));
    const n = Math.max(...allowed) + 1;
    const t0 = performance.now();
    let ranking: LlmRanking;
    let usd = 0;
    try {
      const reply = await veniceTransport({ model, apiKey })(prompt);
      usd = reply.usd;
      ranking = parseRanking(reply.text, n, allowed);
    } catch (e) {
      ranking = emptyRanking(failureStatus(e));
      // A timed-out call may still be billed; count its worst case against the cap.
      if (ranking.status === 'timeout') usd = worstCaseUsd(model, prompt);
    }
    const ms = Math.round(performance.now() - t0);
    if (usd > 0) await addSpend(kv, usd, now);

    logLine({ status: ranking.status, cands: cands.length, ranked: ranking.order.length, ms, usd: Number(usd.toFixed(6)) });
    return json(ranking, 200, req, { 'x-halfnod-ms': String(ms) });
  } catch (e) {
    logLine({ failed: e instanceof Error ? e.name : 'unknown' });
    return json({ error: 'server' }, 500, req);
  }
}
