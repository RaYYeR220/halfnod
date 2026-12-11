import type { LlmRequest, Transport } from '@halfnod/engine';

export const VENICE_CHAT_URL = 'https://api.venice.ai/api/v1/chat/completions';
export const DEFAULT_MODEL = 'openai-gpt-6-luna';
export const MAX_TOKENS = 600;
export const TIMEOUT_MS = 15_000;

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

/** Models missing from the table are priced high on purpose, so the daily cap still holds. */
export const UNKNOWN_MODEL_PRICE: ModelInfo = { in: 5, out: 25 };

export interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

export function modelInfo(model: string): ModelInfo {
  return Object.hasOwn(MODELS, model) ? MODELS[model] : UNKNOWN_MODEL_PRICE;
}

export function usdFor(model: string, usage: Usage | undefined): number {
  const { in: pin, out: pout } = modelInfo(model);
  const tokens = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return (tokens(usage?.prompt_tokens) * pin + tokens(usage?.completion_tokens) * pout) / 1e6;
}

/** Cost if the call used its whole output allowance; charged when usage never arrives. */
export function worstCaseUsd(model: string, req: LlmRequest, maxTokens: number = MAX_TOKENS): number {
  const { in: pin, out: pout } = modelInfo(model);
  const inputTokens = Math.ceil((req.system.length + req.user.length) / 3);
  return (inputTokens * pin + maxTokens * pout) / 1e6;
}

export function modelFromEnv(env: Record<string, string | undefined> = process.env): string {
  return env.HALFNOD_MODEL?.trim() || DEFAULT_MODEL;
}

export function requestBody(model: string, req: LlmRequest, maxTokens: number = MAX_TOKENS): Record<string, unknown> {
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
  const effort = modelInfo(model).reasoningEffort;
  if (effort) body.reasoning_effort = effort;
  return body;
}

export class VeniceError extends Error {
  override name = 'VeniceError';
  constructor(readonly status: number) {
    super(`Venice HTTP ${status}`);
  }
}

let fetchOverride: typeof fetch | null = null;

/** Replaces the HTTP client used for Venice (tests); null restores the global fetch. */
export function setVeniceFetch(f: typeof fetch | null): void {
  fetchOverride = f;
}

export interface VeniceOptions {
  model: string;
  apiKey: string;
  maxTokens?: number;
  timeoutMs?: number;
}

/**
 * One chat completion per call, no retries: the caller asks again on its next scan cycle.
 * A timeout rejects with a TimeoutError, an HTTP failure with VeniceError.
 */
export function veniceTransport(opts: VeniceOptions): Transport {
  const maxTokens = opts.maxTokens ?? MAX_TOKENS;
  const timeoutMs = opts.timeoutMs ?? TIMEOUT_MS;
  return async (req) => {
    const doFetch = fetchOverride ?? fetch;
    const t0 = performance.now();
    const res = await doFetch(VENICE_CHAT_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody(opts.model, req, maxTokens)),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new VeniceError(res.status);
    }
    const json = (await res.json()) as { choices?: { message?: { content?: unknown } }[]; usage?: Usage };
    const content = json.choices?.[0]?.message?.content;
    return {
      text: typeof content === 'string' ? content : '',
      ms: performance.now() - t0,
      usd: usdFor(opts.model, json.usage),
    };
  };
}
