import { afterEach, describe, expect, it } from 'vitest';
import { getKV, kvConfig, memoryKV, setKV, upstashKV } from '../src/lib/store';

afterEach(() => setKV(null));

describe('memoryKV', () => {
  it('increments integers and floats from zero', async () => {
    const kv = memoryKV();
    expect(await kv.incr('a')).toBe(1);
    expect(await kv.incr('a')).toBe(2);
    expect(await kv.incrbyfloat('f', 0)).toBe(0);
    expect(await kv.incrbyfloat('f', 0.25)).toBeCloseTo(0.25, 12);
    expect(await kv.incrbyfloat('f', 0.5)).toBeCloseTo(0.75, 12);
  });

  it('pushes to lists and reads ranges with Redis index rules', async () => {
    const kv = memoryKV();
    expect(await kv.rpush('l', 'a')).toBe(1);
    expect(await kv.rpush('l', 'b')).toBe(2);
    expect(await kv.rpush('l', 'c')).toBe(3);
    expect(await kv.lrange('l', 0, -1)).toEqual(['a', 'b', 'c']);
    expect(await kv.lrange('l', 1, 1)).toEqual(['b']);
    expect(await kv.lrange('l', -2, -1)).toEqual(['b', 'c']);
    expect(await kv.lrange('l', 5, -1)).toEqual([]);
    expect(await kv.lrange('missing', 0, -1)).toEqual([]);
  });

  it('expires keys after their TTL and keeps the TTL across increments', async () => {
    let t = 1_000_000;
    const kv = memoryKV(() => t);
    await kv.incr('c');
    await kv.expire('c', 10);
    await kv.rpush('l', 'x');
    await kv.expire('l', 10);
    t += 9_000;
    expect(await kv.incr('c')).toBe(2);
    t += 1_001;
    expect(await kv.incr('c')).toBe(1);
    expect(await kv.lrange('l', 0, -1)).toEqual([]);
  });

  it('rejects list operations on a counter and the reverse', async () => {
    const kv = memoryKV();
    await kv.incr('c');
    await expect(kv.rpush('c', 'x')).rejects.toThrow();
    await kv.rpush('l', 'x');
    await expect(kv.incr('l')).rejects.toThrow();
  });
});

describe('kvConfig', () => {
  it('reads the Vercel KV variables', () => {
    expect(kvConfig({ KV_REST_API_URL: 'https://kv.example', KV_REST_API_TOKEN: 't1' })).toEqual({ url: 'https://kv.example', token: 't1' });
  });

  it('reads the Upstash variables', () => {
    expect(kvConfig({ UPSTASH_REDIS_REST_URL: 'https://up.example', UPSTASH_REDIS_REST_TOKEN: 't2' })).toEqual({
      url: 'https://up.example',
      token: 't2',
    });
  });

  it('returns null when either half is missing', () => {
    expect(kvConfig({})).toBeNull();
    expect(kvConfig({ KV_REST_API_URL: 'https://kv.example' })).toBeNull();
    expect(kvConfig({ UPSTASH_REDIS_REST_TOKEN: 't' })).toBeNull();
  });
});

describe('getKV', () => {
  it('uses the injected store when one is set', async () => {
    const kv = memoryKV();
    setKV(kv);
    expect(getKV()).toBe(kv);
  });

  it('falls back to one shared in-memory store without Redis env', async () => {
    const a = getKV({});
    const b = getKV({});
    expect(a).toBe(b);
    await a.incr('shared');
    expect(await b.incr('shared')).toBe(2);
  });

  it('builds an Upstash store when Redis env is present', () => {
    const kv = getKV({ KV_REST_API_URL: 'https://kv.example', KV_REST_API_TOKEN: 't' });
    expect(kv).not.toBe(getKV({}));
    expect(typeof kv.lrange).toBe('function');
  });

  it('upstashKV refuses to start without credentials', () => {
    expect(() => upstashKV({})).toThrow(/KV_REST_API_URL/);
  });
});
