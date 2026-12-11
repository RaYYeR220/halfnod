import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Budget, BudgetExceeded, usdFor, veniceBalance, veniceTransport } from '../src/venice';

const req = { system: 'sys', user: 'user' };
const dirs: string[] = [];

function cacheDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'venice-test-'));
  dirs.push(d);
  return d;
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function reply(status: number, content = '{"ranking":[1]}'): Response {
  const body = status === 200 ? { choices: [{ message: { content } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } } : { error: 'x' };
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function stub(statuses: number[]) {
  const calls: RequestInit[] = [];
  const impl = (async (_url: string | URL | Request, init?: RequestInit) => {
    calls.push(init ?? {});
    return reply(statuses[Math.min(calls.length - 1, statuses.length - 1)]);
  }) as typeof fetch;
  return { impl, calls };
}

describe('usdFor', () => {
  it('prices usage per million tokens', () => {
    expect(usdFor('qwen-4-35b-a3b', { prompt_tokens: 1e6, completion_tokens: 1e6 })).toBeCloseTo(0.34, 10);
    expect(() => usdFor('unknown-model', {})).toThrow();
  });
});

describe('veniceTransport', () => {
  it('retries once on a 5xx and tracks spend from usage', async () => {
    const { impl, calls } = stub([503, 200]);
    const budget = new Budget(1);
    const t = veniceTransport({ model: 'claude-haiku-5-5', apiKey: 'k', budget, fetchImpl: impl, cacheDir: cacheDir() });
    const out = await t(req);
    expect(calls).toHaveLength(2);
    expect(out.text).toBe('{"ranking":[1]}');
    expect(out.usd).toBeCloseTo((1000 * 0.1 + 100 * 0.5) / 1e6, 12);
    expect(budget.spent).toBeCloseTo(out.usd, 12);
  });

  it('does not retry a second 5xx or any 4xx', async () => {
    const twice = stub([502, 500, 200]);
    const t = veniceTransport({ model: 'claude-haiku-5-5', apiKey: 'k', budget: new Budget(1), fetchImpl: twice.impl, cacheDir: cacheDir() });
    await expect(t(req)).rejects.toThrow(/500/);
    expect(twice.calls).toHaveLength(2);
    const bad = stub([429, 200]);
    const t2 = veniceTransport({ model: 'claude-haiku-5-5', apiKey: 'k', budget: new Budget(1), fetchImpl: bad.impl, cacheDir: cacheDir() });
    await expect(t2(req)).rejects.toThrow(/429/);
    expect(bad.calls).toHaveLength(1);
  });

  it('serves repeated requests from the disk cache without spending', async () => {
    const { impl, calls } = stub([200]);
    const budget = new Budget(1);
    const dir = cacheDir();
    const t = veniceTransport({ model: 'mistral-small-3-2-24b-instruct', apiKey: 'k', budget, fetchImpl: impl, cacheDir: dir });
    const first = await t(req);
    const again = await veniceTransport({ model: 'mistral-small-3-2-24b-instruct', apiKey: 'k', budget, fetchImpl: impl, cacheDir: dir })(req);
    expect(calls).toHaveLength(1);
    expect(again).toEqual(first);
    expect(budget.spent).toBeCloseTo(first.usd, 12);
  });

  it('refuses a call whose worst case would cross the cap', async () => {
    const { impl, calls } = stub([200]);
    const t = veniceTransport({ model: 'gemini-3-5-flash-lite', apiKey: 'k', budget: new Budget(0.0001), fetchImpl: impl, cacheDir: cacheDir() });
    await expect(t(req)).rejects.toBeInstanceOf(BudgetExceeded);
    expect(calls).toHaveLength(0);
  });

  it('sends the model, both messages and a bearer key', async () => {
    const { impl, calls } = stub([200]);
    await veniceTransport({ model: 'openai-gpt-6-luna', apiKey: 'secret', budget: new Budget(1), fetchImpl: impl, cacheDir: cacheDir() })(req);
    const body = JSON.parse(String(calls[0].body));
    expect(body.model).toBe('openai-gpt-6-luna');
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(['system', 'user']);
    expect(body.reasoning_effort).toBe('none');
    expect((calls[0].headers as Record<string, string>).Authorization).toBe('Bearer secret');
  });
});

describe('veniceBalance', () => {
  it('reads data.balances.USD', async () => {
    const impl = (async () => new Response(JSON.stringify({ data: { balances: { USD: 12.5 } } }))) as typeof fetch;
    expect(await veniceBalance('k', impl)).toBe(12.5);
  });
});
