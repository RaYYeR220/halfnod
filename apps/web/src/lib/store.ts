import { Redis } from '@upstash/redis';

/** The few Redis commands the API needs; values are plain strings. */
export interface KV {
  incrbyfloat(key: string, n: number): Promise<number>;
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<void>;
  rpush(key: string, value: string): Promise<number>;
  lrange(key: string, start: number, stop: number): Promise<string[]>;
}

type Env = Record<string, string | undefined>;

/** Redis REST credentials from the Vercel Marketplace (KV_*) or plain Upstash (UPSTASH_*) variables. */
export function kvConfig(env: Env = process.env): { url: string; token: string } | null {
  const pairs: [string | undefined, string | undefined][] = [
    [env.KV_REST_API_URL, env.KV_REST_API_TOKEN],
    [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN],
  ];
  for (const [url, token] of pairs) {
    if (url?.trim() && token?.trim()) return { url: url.trim(), token: token.trim() };
  }
  return null;
}

export function upstashKV(env: Env = process.env): KV {
  const cfg = kvConfig(env);
  if (!cfg) throw new Error('set KV_REST_API_URL and KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN)');
  const r = new Redis({ url: cfg.url, token: cfg.token, automaticDeserialization: false, enableTelemetry: false });
  return {
    incrbyfloat: async (k, n) => Number(await r.incrbyfloat(k, n)),
    incr: async (k) => Number(await r.incr(k)),
    expire: async (k, s) => {
      await r.expire(k, s);
    },
    rpush: async (k, v) => Number(await r.rpush(k, v)),
    lrange: async (k, a, b) => (await r.lrange<string>(k, a, b)).map(String),
  };
}

interface Entry {
  value: number | string[];
  expiresAt: number | null;
}

/** Single-process stand-in for dev and tests: same semantics, no persistence. */
export function memoryKV(now: () => number = Date.now): KV {
  const data = new Map<string, Entry>();

  const live = (k: string): Entry | undefined => {
    const e = data.get(k);
    if (e && e.expiresAt !== null && e.expiresAt <= now()) {
      data.delete(k);
      return undefined;
    }
    return e;
  };

  const addNumber = (k: string, n: number): number => {
    const e = live(k);
    if (e && typeof e.value !== 'number') throw new Error(`WRONGTYPE ${k} is not a number`);
    const value = (e ? (e.value as number) : 0) + n;
    data.set(k, { value, expiresAt: e?.expiresAt ?? null });
    return value;
  };

  return {
    incrbyfloat: async (k, n) => addNumber(k, n),
    incr: async (k) => addNumber(k, 1),
    expire: async (k, s) => {
      const e = live(k);
      if (e) e.expiresAt = now() + s * 1000;
    },
    rpush: async (k, v) => {
      const e = live(k);
      if (e && !Array.isArray(e.value)) throw new Error(`WRONGTYPE ${k} is not a list`);
      const list = e ? (e.value as string[]) : [];
      list.push(v);
      if (!e) data.set(k, { value: list, expiresAt: null });
      return list.length;
    },
    lrange: async (k, start, stop) => {
      const e = live(k);
      if (!e) return [];
      if (!Array.isArray(e.value)) throw new Error(`WRONGTYPE ${k} is not a list`);
      const len = e.value.length;
      const a = Math.max(0, start < 0 ? len + start : start);
      const b = Math.min(len - 1, stop < 0 ? len + stop : stop);
      return a > b ? [] : e.value.slice(a, b + 1);
    },
  };
}

let injected: KV | null = null;
let shared: KV | null = null;
let upstash: { key: string; kv: KV } | null = null;

/** Overrides the store (tests); pass null to go back to env-based selection. */
export function setKV(kv: KV | null): void {
  injected = kv;
  shared = null;
  upstash = null;
}

/** Upstash when its env is present, otherwise one in-memory store per process. */
export function getKV(env: Env = process.env): KV {
  if (injected) return injected;
  const cfg = kvConfig(env);
  if (cfg) {
    const key = `${cfg.url}\n${cfg.token}`;
    if (upstash?.key !== key) upstash = { key, kv: upstashKV(env) };
    return upstash.kv;
  }
  shared ??= memoryKV();
  return shared;
}
