import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LlmRequest, Transport } from '@halfnod/engine';
import { BENCH_DIR } from './data';

export const VENICE_API = 'https://api.venice.ai/api/v1';
export const CACHE_DIR = resolve(BENCH_DIR, '.llm-cache');

export interface ModelInfo {
  /** USD per 1M input tokens. */
  in: number;
  /** USD per 1M output tokens. */
  out: number;
  reasoningEffort?: string;
}

export const MODELS: Record<string, ModelInfo> = {
  'qwen-4-35b-a3b': { in: 0.04, out: 0.3 },
  'openai-gpt-6-luna': { in: 0.1, out: 0.5, reasoningEffort: 'none' },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, reasoningEffort: 'none' },
  'gemini-3-5-flash-lite': { in: 0.375, out: 3.125, reasoningEffort: 'low' },
  'mistral-small-3-2-24b-instruct': { in: 0.075, out: 0.2 },
};

export interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

export function modelInfo(model: string): ModelInfo {
  const info = Object.hasOwn(MODELS, model) ? MODELS[model] : undefined;
  if (!info) throw new Error(`no price for model ${model}`);
  return info;
}

export function usdFor(model: string, usage: Usage | undefined): number {
  const { in: pin, out: pout } = modelInfo(model);
  return ((usage?.prompt_tokens ?? 0) * pin + (usage?.completion_tokens ?? 0) * pout) / 1e6;
}

export class BudgetExceeded extends Error {
  override name = 'BudgetExceeded';
}

/** Spend tracked from response usage; calls whose worst case would cross maxUsd are refused. */
export class Budget {
  spent = 0;
  /** Worst-case cost of calls that timed out, since their usage is never seen. */
  unaccounted = 0;
  calls = 0;
  constructor(readonly maxUsd: number) {}

  reserve(worstCase: number): void {
    if (this.spent + this.unaccounted + worstCase > this.maxUsd) {
      throw new BudgetExceeded(`spend ${this.total().toFixed(4)} + ${worstCase.toFixed(4)} would exceed ${this.maxUsd} USD`);
    }
  }

  total(): number {
    return this.spent + this.unaccounted;
  }
}

export class VeniceError extends Error {
  override name = 'VeniceError';
  constructor(
    readonly status: number,
    detail: string,
  ) {
    super(`Venice HTTP ${status}: ${detail}`);
  }
}

export interface CallInfo {
  model: string;
  cached: boolean;
  ms: number;
  usd: number;
  usage?: Usage;
}

export interface VeniceOptions {
  model: string;
  apiKey: string;
  budget: Budget;
  maxTokens?: number;
  timeoutMs?: number;
  cacheDir?: string;
  fetchImpl?: typeof fetch;
  onCall?: (info: CallInfo) => void;
}

interface CacheEntry {
  model: string;
  text: string;
  ms: number;
  usd: number;
  usage?: Usage;
}

export function requestBody(model: string, req: LlmRequest, maxTokens: number): Record<string, unknown> {
  const info = modelInfo(model);
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: req.system },
      { role: 'user', content: req.user },
    ],
    temperature: 0,
    max_tokens: maxTokens,
    response_format: { type: 'json_object' },
    venice_parameters: { include_venice_system_prompt: false, disable_thinking: true, strip_thinking_response: true },
  };
  if (info.reasoningEffort) body.reasoning_effort = info.reasoningEffort;
  return body;
}

function worstCaseUsd(model: string, req: LlmRequest, maxTokens: number): number {
  const { in: pin, out: pout } = modelInfo(model);
  const inputTokens = Math.ceil((req.system.length + req.user.length) / 3);
  return (inputTokens * pin + maxTokens * pout) / 1e6;
}

/**
 * OpenAI-compatible chat transport for Venice with an on-disk response cache keyed by
 * sha256 of the request body. Retries once on 5xx; a timeout surfaces as TimeoutError.
 * Returned usd is the cost of the original call, also on cache hits.
 */
export function veniceTransport(opts: VeniceOptions): Transport {
  const maxTokens = opts.maxTokens ?? 800;
  const timeoutMs = opts.timeoutMs ?? 20_000;
  const doFetch = opts.fetchImpl ?? fetch;
  modelInfo(opts.model);
  const dir = resolve(opts.cacheDir ?? CACHE_DIR, opts.model);
  mkdirSync(dir, { recursive: true });

  return async (req) => {
    const body = requestBody(opts.model, req, maxTokens);
    const payload = JSON.stringify(body);
    const file = resolve(dir, `${createHash('sha256').update(payload).digest('hex')}.json`);
    if (existsSync(file)) {
      const hit = JSON.parse(readFileSync(file, 'utf8')) as CacheEntry;
      opts.onCall?.({ model: opts.model, cached: true, ms: hit.ms, usd: hit.usd, usage: hit.usage });
      return { text: hit.text, ms: hit.ms, usd: hit.usd };
    }

    const worst = worstCaseUsd(opts.model, req, maxTokens);
    opts.budget.reserve(worst);
    for (let attempt = 0; ; attempt++) {
      const t0 = performance.now();
      let res: Response;
      let json: { choices?: { message?: { content?: unknown } }[]; usage?: Usage };
      try {
        res = await doFetch(`${VENICE_API}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' },
          body: payload,
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status >= 500 && attempt === 0) {
          await res.body?.cancel();
          continue;
        }
        if (!res.ok) throw new VeniceError(res.status, (await res.text()).slice(0, 300));
        json = (await res.json()) as typeof json;
      } catch (e) {
        if ((e as { name?: unknown } | null)?.name === 'TimeoutError') opts.budget.unaccounted += worst;
        throw e;
      }
      const ms = performance.now() - t0;
      const usd = usdFor(opts.model, json.usage);
      opts.budget.spent += usd;
      opts.budget.calls += 1;
      const content = json.choices?.[0]?.message?.content;
      const text = typeof content === 'string' ? content : '';
      const entry: CacheEntry = { model: opts.model, text, ms, usd, usage: json.usage };
      writeFileSync(file, JSON.stringify(entry));
      opts.onCall?.({ model: opts.model, cached: false, ms, usd, usage: json.usage });
      return { text, ms, usd };
    }
  };
}

/** Remaining USD balance of the key, or null when the endpoint does not report one. */
export async function veniceBalance(apiKey: string, fetchImpl: typeof fetch = fetch): Promise<number | null> {
  const res = await fetchImpl(`${VENICE_API}/api_keys/rate_limits`, {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new VeniceError(res.status, (await res.text()).slice(0, 300));
  const json = (await res.json()) as { data?: { balances?: { USD?: unknown } } };
  const usd = json.data?.balances?.USD;
  return typeof usd === 'number' ? usd : typeof usd === 'string' && usd.trim() !== '' ? Number(usd) : null;
}

export function apiKeyFromEnv(): string {
  const key = process.env.VENICE_API_KEY?.trim();
  if (!key) throw new Error('set VENICE_API_KEY');
  return key;
}
