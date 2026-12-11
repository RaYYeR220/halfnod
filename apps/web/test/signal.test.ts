import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GET, OPTIONS, POST } from '../src/app/api/signal/route';
import { memoryKV, setKV } from '../src/lib/store';

const SITE = 'https://halfnod.test';
const EXT = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
const ROOM = 'k7q2m4x9t3w8p5z6r1n0vb';

let clock = 1_800_000_000_000;

beforeEach(() => {
  clock = 1_800_000_000_000;
  setKV(memoryKV(() => clock));
});

afterEach(() => setKV(null));

function post(payload: unknown, opts: { origin?: string; raw?: string } = {}): Promise<Response> {
  const headers = new Headers({ 'content-type': 'application/json' });
  if (opts.origin) headers.set('origin', opts.origin);
  return POST(new Request(`${SITE}/api/signal`, { method: 'POST', headers, body: opts.raw ?? JSON.stringify(payload) }));
}

function get(params: Record<string, string>, origin?: string): Promise<Response> {
  const qs = new URLSearchParams(params).toString();
  return GET(new Request(`${SITE}/api/signal?${qs}`, { headers: origin ? { origin } : {} }));
}

async function inbox(room: string, who: 'ext' | 'phone', after?: number): Promise<{ n: number; msg: unknown }[]> {
  const res = await get({ room, for: who, ...(after === undefined ? {} : { after: String(after) }) });
  expect(res.status).toBe(200);
  return (await res.json()).msgs;
}

describe('/api/signal', () => {
  it('relays ext → phone → ext in order of n', async () => {
    const offer = { type: 'offer', sdp: 'v=0\r\no=- 1 2 IN IP4 127.0.0.1' };
    const cand = { candidate: 'candidate:1 1 udp 2122260223 192.168.1.4 54321 typ host', sdpMid: '0' };
    const r1 = await post({ room: ROOM, from: 'ext', msg: offer });
    expect(r1.status).toBe(200);
    expect(await r1.json()).toEqual({ ok: true, n: 1 });
    expect(await (await post({ room: ROOM, from: 'ext', msg: cand })).json()).toEqual({ ok: true, n: 2 });

    expect(await inbox(ROOM, 'phone')).toEqual([
      { n: 1, msg: offer },
      { n: 2, msg: cand },
    ]);
    expect(await inbox(ROOM, 'ext')).toEqual([]);

    const answer = { type: 'answer', sdp: 'v=0' };
    expect(await (await post({ room: ROOM, from: 'phone', msg: answer })).json()).toEqual({ ok: true, n: 3 });
    expect(await inbox(ROOM, 'ext', 0)).toEqual([{ n: 3, msg: answer }]);

    expect(await inbox(ROOM, 'phone', 2)).toEqual([]);
    await post({ room: ROOM, from: 'ext', msg: null });
    expect(await inbox(ROOM, 'phone', 2)).toEqual([{ n: 4, msg: null }]);
    expect(await inbox(ROOM, 'phone', 1)).toEqual([
      { n: 2, msg: cand },
      { n: 4, msg: null },
    ]);
  });

  it('keeps rooms apart', async () => {
    await post({ room: ROOM, from: 'ext', msg: 'a' });
    expect(await inbox(`${ROOM}x`, 'phone')).toEqual([]);
  });

  it('rejects rooms shorter than 16 characters with 400', async () => {
    const short = 'abc123def456ghi';
    expect(short).toHaveLength(15);
    const p = await post({ room: short, from: 'ext', msg: 1 });
    expect(p.status).toBe(400);
    expect((await p.json()).error).toBe('invalid');
    expect((await get({ room: short, for: 'phone' })).status).toBe(400);
    expect((await post({ room: `${short}j`, from: 'ext', msg: 1 })).status).toBe(200);
  });

  const badPosts: [string, unknown][] = [
    ['a room with other characters', { room: 'room with spaces 123', from: 'ext', msg: 1 }],
    ['an unknown sender', { room: ROOM, from: 'laptop', msg: 1 }],
    ['a missing message', { room: ROOM, from: 'ext' }],
    ['a message over 16 KB', { room: ROOM, from: 'ext', msg: 'x'.repeat(16_500) }],
    ['a non-object body', [ROOM]],
  ];
  it.each(badPosts)('rejects a post with %s with 400', async (_name, payload) => {
    expect((await post(payload)).status).toBe(400);
  });

  it('rejects a post that is not JSON with 400', async () => {
    const res = await post(null, { raw: '{"room":' });
    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe('invalid');
  });

  const badGets: [string, Record<string, string>][] = [
    ['no room', { for: 'ext' }],
    ['an unknown recipient', { room: ROOM, for: 'tv' }],
    ['a negative after', { room: ROOM, for: 'ext', after: '-1' }],
    ['a non-numeric after', { room: ROOM, for: 'ext', after: 'abc' }],
  ];
  it.each(badGets)('rejects a poll with %s with 400', async (_name, params) => {
    expect((await get(params)).status).toBe(400);
  });

  it('holds at most 50 messages per room, then answers 429 full', async () => {
    for (let i = 1; i <= 50; i++) {
      const res = await post({ room: ROOM, from: i % 2 ? 'ext' : 'phone', msg: i });
      expect(res.status).toBe(200);
    }
    const res = await post({ room: ROOM, from: 'ext', msg: 51 });
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ error: 'full' });
    expect(await inbox(ROOM, 'phone')).toHaveLength(25);
  });

  it('lets a full room expire even while a client keeps knocking', async () => {
    for (let i = 1; i <= 50; i++) await post({ room: ROOM, from: 'ext', msg: i });
    for (let s = 0; s < 5; s++) {
      clock += 100_000;
      expect((await post({ room: ROOM, from: 'phone', msg: 'hello' })).status).toBe(429);
    }
    clock += 101_000;
    expect(await (await post({ room: ROOM, from: 'phone', msg: 'hello' })).json()).toEqual({ ok: true, n: 1 });
  });

  it('forgets a room 600 s after its last message', async () => {
    await post({ room: ROOM, from: 'ext', msg: 'offer' });
    clock += 599_000;
    expect(await inbox(ROOM, 'phone')).toHaveLength(1);
    await post({ room: ROOM, from: 'ext', msg: 'again' });
    clock += 599_000;
    expect(await inbox(ROOM, 'phone')).toHaveLength(2);
    clock += 2_000;
    expect(await inbox(ROOM, 'phone')).toEqual([]);
    expect(await (await post({ room: ROOM, from: 'ext', msg: 'fresh' })).json()).toEqual({ ok: true, n: 1 });
  });

  it('answers CORS for the extension and refuses other web origins', async () => {
    const pre = await OPTIONS(new Request(`${SITE}/api/signal`, { method: 'OPTIONS', headers: { origin: EXT } }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe(EXT);
    const ok = await post({ room: ROOM, from: 'ext', msg: 1 }, { origin: EXT });
    expect(ok.headers.get('access-control-allow-origin')).toBe(EXT);
    expect((await get({ room: ROOM, for: 'phone' }, SITE)).status).toBe(200);
    expect((await get({ room: ROOM, for: 'phone' }, 'https://evil.example')).status).toBe(403);
    expect((await post({ room: ROOM, from: 'ext', msg: 1 }, { origin: 'https://evil.example' })).status).toBe(403);
  });
});
