import { buildPrompt, type El } from '@halfnod/engine';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPTIONS, POST } from '../src/app/api/rank/route';
import { spendKey } from '../src/lib/limits';
import { memoryKV, setKV, type KV } from '../src/lib/store';
import { setVeniceFetch } from '../src/lib/venice';

const SITE = 'https://halfnod.test';
const EXT = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';

function el(id: string, tag: string, text: string, y: number, extra: Partial<El> = {}): El {
  return { id, tag, text, bbox: [10, y, 120, 30], clickable: true, ...extra };
}

const cands = [
  { idx: 0, el: el('q', 'input', '', 100, { placeholder: 'Search', inputType: 'text', clickable: false }) },
  { idx: 3, el: el('go', 'button', 'Search', 100) },
  { idx: 7, el: el('cart', 'a', 'Cart', 20) },
];

const body = { goal: 'buy a red dress', prev: ['Click "Women"'], cands, host: 'shop.example' };

function rankRequest(payload: unknown, opts: { ip?: string; origin?: string; raw?: string } = {}): Request {
  const headers = new Headers({ 'content-type': 'application/json', 'x-forwarded-for': opts.ip ?? '203.0.113.7' });
  if (opts.origin) headers.set('origin', opts.origin);
  return new Request(`${SITE}/api/rank`, { method: 'POST', headers, body: opts.raw ?? JSON.stringify(payload) });
}

function completion(content: string, usage = { prompt_tokens: 1000, completion_tokens: 200 }): Response {
  return new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }], usage }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

interface VeniceCall {
  url: string;
  init: RequestInit;
  body: Record<string, unknown>;
}

function fakeVenice(reply: () => Response | Promise<Response>): VeniceCall[] {
  const calls: VeniceCall[] = [];
  setVeniceFetch(async (url, init) => {
    calls.push({ url: String(url), init: init ?? {}, body: JSON.parse(String(init?.body)) });
    return reply();
  });
  return calls;
}

const GOOD =
  '{"ranking":[3,0],"probs":[0.6,0.3],"values":{"0":["red dress"]},' +
  '"macros":[{"label":"Search red dress","actions":[{"idx":0,"op":"TYPE","value":"red dress"},{"idx":3,"op":"CLICK"}]}]}';

let kv: KV;

beforeEach(() => {
  kv = memoryKV();
  setKV(kv);
  vi.stubEnv('VENICE_API_KEY', 'test-key');
  vi.stubEnv('HALFNOD_MODEL', '');
  vi.stubEnv('DAILY_USD_CAP', '');
});

afterEach(() => {
  setKV(null);
  setVeniceFetch(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const spent = () => kv.incrbyfloat(spendKey(), 0);

describe('POST /api/rank', () => {
  it('returns the parsed ranking and the model latency header', async () => {
    fakeVenice(() => completion(GOOD));
    const res = await POST(rankRequest(body));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-halfnod-ms')).toMatch(/^\d+$/);
    expect(await res.json()).toEqual({
      order: [3, 0],
      probs: [0.6, 0.3],
      values: { 0: ['red dress'] },
      macros: [
        {
          label: 'Search red dress',
          actions: [
            { idx: 0, op: 'TYPE', value: 'red dress' },
            { idx: 3, op: 'CLICK' },
          ],
        },
      ],
      status: 'ok',
    });
  });

  it('sends the engine prompt to Venice with the default model, temperature 0 and 600 tokens', async () => {
    const calls = fakeVenice(() => completion(GOOD));
    await POST(rankRequest(body));
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.url).toBe('https://api.venice.ai/api/v1/chat/completions');
    expect(new Headers(call.init.headers).get('authorization')).toBe('Bearer test-key');
    expect(call.init.signal).toBeInstanceOf(AbortSignal);
    expect(call.body.model).toBe('openai-gpt-6-luna');
    expect(call.body.temperature).toBe(0);
    expect(call.body.max_tokens).toBe(600);
    const prompt = buildPrompt(body.goal, body.prev, cands);
    expect(call.body.messages).toEqual([
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ]);
  });

  it('uses the model named in HALFNOD_MODEL', async () => {
    vi.stubEnv('HALFNOD_MODEL', 'mistral-small-3-2-24b-instruct');
    const calls = fakeVenice(() => completion(GOOD));
    await POST(rankRequest(body));
    expect(calls[0].body.model).toBe('mistral-small-3-2-24b-instruct');
  });

  it('drops ranked indices that were not among the candidates', async () => {
    fakeVenice(() => completion('{"ranking":[99,7,1],"probs":[0.5,0.3,0.1]}'));
    const res = await POST(rankRequest(body));
    const ranking = await res.json();
    expect(ranking.status).toBe('ok');
    expect(ranking.order).toEqual([7]);
  });

  it('adds the priced usage to the spend key of the UTC day', async () => {
    fakeVenice(() => completion(GOOD, { prompt_tokens: 1000, completion_tokens: 200 }));
    await POST(rankRequest(body));
    expect(spendKey()).toMatch(/^spend:\d{4}-\d{2}-\d{2}$/);
    // openai-gpt-6-luna: 0.10 USD in / 0.50 USD out per 1M tokens
    expect(await spent()).toBeCloseTo(0.0002, 10);
  });

  it('refuses with 429 budget once the day has spent the cap, without calling Venice', async () => {
    const calls = fakeVenice(() => completion(GOOD));
    await kv.incrbyfloat(spendKey(), 2);
    const res = await POST(rankRequest(body));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'budget' });
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(calls).toHaveLength(0);
  });

  it('reads the cap from DAILY_USD_CAP', async () => {
    vi.stubEnv('DAILY_USD_CAP', '0.5');
    fakeVenice(() => completion(GOOD, { prompt_tokens: 0, completion_tokens: 0 }));
    await kv.incrbyfloat(spendKey(), 0.4);
    expect((await POST(rankRequest(body))).status).toBe(200);
    await kv.incrbyfloat(spendKey(), 0.1);
    expect((await POST(rankRequest(body))).status).toBe(429);
  });

  it('allows 120 requests per IP per 10 minutes, then 429 rate', async () => {
    const calls = fakeVenice(() => completion(GOOD, { prompt_tokens: 0, completion_tokens: 0 }));
    for (let i = 0; i < 120; i++) expect((await POST(rankRequest(body))).status).toBe(200);
    const res = await POST(rankRequest(body));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'rate' });
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(calls).toHaveLength(120);
    expect((await POST(rankRequest(body, { ip: '198.51.100.9' }))).status).toBe(200);
  });

  it('rejects a body that is not JSON with 400', async () => {
    const calls = fakeVenice(() => completion(GOOD));
    const res = await POST(rankRequest(null, { raw: '{"goal": "oops",' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid');
    expect(calls).toHaveLength(0);
  });

  const many = (n: number) => Array.from({ length: n }, (_, i) => ({ idx: i, el: el(`e${i}`, 'a', `Link ${i}`, i * 40) }));
  const invalid: [string, unknown][] = [
    ['more than 80 candidates', { ...body, cands: many(81) }],
    ['text over 60 characters', { ...body, cands: [{ idx: 0, el: el('x', 'a', 'x'.repeat(61), 0) }] }],
    ['no candidates', { ...body, cands: [] }],
    ['a goal that is not a string or null', { ...body, goal: 42 }],
    ['prev that is not a list of strings', { ...body, prev: 'Click "Women"' }],
    ['a duplicate idx', { ...body, cands: [cands[0], { ...cands[1], idx: 0 }] }],
    ['a negative idx', { ...body, cands: [{ ...cands[0], idx: -1 }] }],
    ['a fractional idx', { ...body, cands: [{ ...cands[0], idx: 1.5 }] }],
    ['a bbox without four numbers', { ...body, cands: [{ idx: 0, el: { ...cands[0].el, bbox: [1, 2, 3] } }] }],
    ['a missing element', { ...body, cands: [{ idx: 0 }] }],
    ['a host that is not a string', { ...body, host: 7 }],
    ['an array body', [body]],
  ];
  it.each(invalid)('rejects %s with 400', async (_name, payload) => {
    const calls = fakeVenice(() => completion(GOOD));
    const res = await POST(rankRequest(payload));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid');
    expect(calls).toHaveLength(0);
  });

  it('accepts 80 candidates and 60-character text', async () => {
    const calls = fakeVenice(() => completion('{"ranking":[79]}'));
    const cs = many(80);
    cs[0] = { idx: 0, el: el('long', 'a', 'y'.repeat(60), 0, { href: 'https://a.example/p?token=S3CR3T' }) };
    const res = await POST(rankRequest({ goal: null, prev: [], cands: cs, host: 'a.example' }));
    expect(res.status).toBe(200);
    expect((await res.json()).order).toEqual([79]);
    expect(JSON.stringify(calls[0].body)).toContain('y'.repeat(59));
    expect(JSON.stringify(calls[0].body)).not.toContain('S3CR3T');
  });

  it('answers 200 with status timeout when Venice times out, charging the worst case', async () => {
    setVeniceFetch(async () => {
      throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    });
    const res = await POST(rankRequest(body));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-halfnod-ms')).toMatch(/^\d+$/);
    expect(await res.json()).toEqual({ order: [], probs: [], values: {}, macros: [], status: 'timeout' });
    expect(await spent()).toBeGreaterThan(0);
  });

  it('answers 200 with status error when Venice fails', async () => {
    fakeVenice(() => new Response('{"error":"upstream"}', { status: 500 }));
    const res = await POST(rankRequest(body));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ order: [], probs: [], values: {}, macros: [], status: 'error' });
    expect(await spent()).toBe(0);
  });

  it('answers 200 with status malformed when the reply has no usable ranking', async () => {
    fakeVenice(() => completion('I think the search button.'));
    const res = await POST(rankRequest(body));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('malformed');
  });

  it('answers 503 when no Venice key is configured', async () => {
    vi.stubEnv('VENICE_API_KEY', '');
    const calls = fakeVenice(() => completion(GOOD));
    const res = await POST(rankRequest(body));
    expect(res.status).toBe(503);
    expect(calls).toHaveLength(0);
  });

  it('never logs page content, the goal or the host', async () => {
    const lines: string[] = [];
    for (const m of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));
      });
    }
    fakeVenice(() => completion(GOOD));
    const secret = {
      goal: 'renew passport zebra',
      prev: ['Click "Quokka account"'],
      cands: [{ idx: 0, el: el('p', 'button', 'Pay Narwhal invoice', 0, { label: 'Axolotl' }) }],
      host: 'bank.example',
    };
    await POST(rankRequest(secret));
    setVeniceFetch(async () => {
      throw new DOMException('timeout', 'TimeoutError');
    });
    await POST(rankRequest(secret));
    const all = lines.join('\n');
    for (const word of ['zebra', 'Quokka', 'Narwhal', 'Axolotl', 'bank.example']) expect(all).not.toContain(word);
  });
});

describe('CORS on /api/rank', () => {
  it('answers the preflight from the extension', async () => {
    const res = await OPTIONS(
      new Request(`${SITE}/api/rank`, {
        method: 'OPTIONS',
        headers: { origin: EXT, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
      }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe(EXT);
    expect(res.headers.get('access-control-allow-methods')).toContain('POST');
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('content-type');
    expect(res.headers.get('access-control-expose-headers')?.toLowerCase()).toContain('x-halfnod-ms');
  });

  it('allows the extension and the site itself', async () => {
    fakeVenice(() => completion(GOOD));
    const fromExt = await POST(rankRequest(body, { origin: EXT }));
    expect(fromExt.status).toBe(200);
    expect(fromExt.headers.get('access-control-allow-origin')).toBe(EXT);
    const fromSite = await POST(rankRequest(body, { origin: SITE }));
    expect(fromSite.status).toBe(200);
  });

  it('refuses other web origins with 403 before spending anything', async () => {
    const calls = fakeVenice(() => completion(GOOD));
    const res = await POST(rankRequest(body, { origin: 'https://evil.example' }));
    expect(res.status).toBe(403);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
    expect(calls).toHaveLength(0);
    const pre = await OPTIONS(new Request(`${SITE}/api/rank`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }));
    expect(pre.headers.get('access-control-allow-origin')).toBeNull();
  });
});
