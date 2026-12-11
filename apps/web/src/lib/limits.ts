import { createHash } from 'node:crypto';
import type { KV } from './store';

export const DEFAULT_DAILY_USD_CAP = 2;
export const RATE_LIMIT = 120;
export const RATE_WINDOW_S = 600;
const DAY_MS = 86_400_000;
/** Spend keys outlive their UTC day a little, then expire. */
const SPEND_TTL_S = 2 * 86_400;

export function spendKey(now: number = Date.now()): string {
  return `spend:${new Date(now).toISOString().slice(0, 10)}`;
}

export function dailyCap(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DAILY_USD_CAP?.trim();
  const cap = raw ? Number(raw) : NaN;
  return Number.isFinite(cap) && cap >= 0 ? cap : DEFAULT_DAILY_USD_CAP;
}

export function secondsToUtcMidnight(now: number = Date.now()): number {
  return Math.max(1, Math.ceil((DAY_MS - (now % DAY_MS)) / 1000));
}

/** True once the UTC day's tracked spend has reached the cap. */
export async function overBudget(kv: KV, cap: number, now: number = Date.now()): Promise<boolean> {
  const key = spendKey(now);
  const spent = await kv.incrbyfloat(key, 0);
  if (spent === 0) await kv.expire(key, SPEND_TTL_S);
  return spent >= cap;
}

export async function addSpend(kv: KV, usd: number, now: number = Date.now()): Promise<number> {
  const key = spendKey(now);
  const total = await kv.incrbyfloat(key, usd);
  if (total <= usd) await kv.expire(key, SPEND_TTL_S);
  return total;
}

/** First address in x-forwarded-for (set by Vercel), else x-real-ip. */
export function clientIp(req: Request): string {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return fwd || req.headers.get('x-real-ip')?.trim() || 'unknown';
}

/** Fixed 10-minute windows per client; the address is stored only as a short hash. */
export async function rateLimit(kv: KV, ip: string, now: number = Date.now()): Promise<{ limited: boolean; retryAfter: number }> {
  const windowMs = RATE_WINDOW_S * 1000;
  const window = Math.floor(now / windowMs);
  const id = createHash('sha256').update(ip).digest('hex').slice(0, 20);
  const key = `rate:${id}:${window}`;
  const count = await kv.incr(key);
  if (count === 1) await kv.expire(key, RATE_WINDOW_S);
  return { limited: count > RATE_LIMIT, retryAfter: Math.max(1, Math.ceil(((window + 1) * windowMs - now) / 1000)) };
}
