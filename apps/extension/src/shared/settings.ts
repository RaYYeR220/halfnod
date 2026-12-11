import type { Mode } from '@halfnod/engine';

export interface Profile {
  name: string;
  email: string;
  phone: string;
  address: string;
}

/**
 * Halfnod's top-level menu. 'tree': value cards only when confident, then the page's scan tree (the
 * default). 'deck': the three-card deck, then "Something else" (kept for A/B field sessions).
 */
export type MenuUi = 'tree' | 'deck';

export interface Settings {
  /** How long each item stays highlighted. */
  intervalMs: number;
  mode: Mode;
  /** Which Halfnod menu (row-column mode ignores it). */
  ui: MenuUi;
  /** 1 = auto-scan with one switch; 2 = one switch moves, the other selects. */
  switches: 1 | 2;
  /** KeyboardEvent.code values that act as the (select) switch. */
  pressKeys: string[];
  /** KeyboardEvent.code values that move the highlight in two-switch mode. */
  nextKeys: string[];
  /** Holding the switch this long goes back instead of selecting. */
  longPressMs: number;
  /** Full loops without a press before scanning pauses. */
  loopsBeforePause: number;
  /** Hosts whose pages are never sent to the ranking API (subdomains included). */
  exclusions: string[];
  apiBase: string;
  /** Ask the ranking API at all; off = local predictions only. */
  ai: boolean;
  /** Also read same-origin iframes. */
  frames: boolean;
  /** Offered as value chips in matching fields; never leaves the browser. */
  profile: Profile;
  /** Pairing room of the phone switch (128-bit base32), kept so the phone reconnects without pairing again. */
  phoneRoom: string | null;
  /** The last timing check, if any. */
  calibration: CalibrationRecord | null;
}

export interface CalibrationRecord {
  /** Epoch ms. */
  at: number;
  trials: number;
  hits: number;
  p90Ms: number;
  recommendedMs: number;
}

export const SETTINGS_KEY = 'settings';
export const DEFAULT_API_BASE = 'https://halfnod.vercel.app';

/** The range offered in the options page; stored values may be anywhere in LIMITS. */
export const INTERVAL_RANGE = { min: 400, max: 2500, step: 50 } as const;
const LIMITS = {
  intervalMs: [100, 5000],
  longPressMs: [500, 5000],
  loopsBeforePause: [0, 20],
} as const;

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  intervalMs: 1000,
  mode: 'halfnod',
  ui: 'tree',
  switches: 1,
  pressKeys: ['Space', 'Enter'],
  nextKeys: ['Tab'],
  longPressMs: 1200,
  loopsBeforePause: 3,
  exclusions: [],
  apiBase: DEFAULT_API_BASE,
  ai: true,
  frames: false,
  profile: { name: '', email: '', phone: '', address: '' },
  phoneRoom: null,
  calibration: null,
}) as Settings;

const PHONE_ROOM = /^[a-z2-7]{26}$/;

function num(v: unknown, [lo, hi]: readonly [number, number], fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
}

function codes(v: unknown, fallback: string[]): string[] {
  if (!Array.isArray(v)) return [...fallback];
  const out = [...new Set(v.filter((c): c is string => typeof c === 'string').map((c) => c.trim()).filter(Boolean))];
  return out.length > 0 ? out : [...fallback];
}

function str(v: unknown, max = 200): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** A host as typed by a person ("https://www.Bank.com/login", "bank.com") reduced to "bank.com". */
export function normalizeHost(raw: string): string {
  let s = raw.trim().toLowerCase();
  if (!s) return '';
  try {
    if (/^[a-z]+:\/\//.test(s)) s = new URL(s).hostname;
  } catch {
    return '';
  }
  s = s.replace(/^\*\./, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  return s.replace(/^www\./, '');
}

export function normalizeApiBase(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim()) return DEFAULT_API_BASE;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_API_BASE;
    return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  } catch {
    return DEFAULT_API_BASE;
  }
}

/** Any stored value, however old or hand-edited, turned into valid settings. */
export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const p = (r.profile && typeof r.profile === 'object' ? r.profile : {}) as Record<string, unknown>;
  const exclusions = Array.isArray(r.exclusions)
    ? [...new Set(r.exclusions.filter((h): h is string => typeof h === 'string').map(normalizeHost).filter(Boolean))]
    : [];
  return {
    intervalMs: num(r.intervalMs, LIMITS.intervalMs, d.intervalMs),
    mode: r.mode === 'rowcol' ? 'rowcol' : 'halfnod',
    ui: r.ui === 'deck' ? 'deck' : 'tree',
    switches: r.switches === 2 || r.switches === '2' ? 2 : 1,
    pressKeys: codes(r.pressKeys, d.pressKeys),
    nextKeys: codes(r.nextKeys, d.nextKeys),
    longPressMs: num(r.longPressMs, LIMITS.longPressMs, d.longPressMs),
    loopsBeforePause: num(r.loopsBeforePause, LIMITS.loopsBeforePause, d.loopsBeforePause),
    exclusions,
    apiBase: normalizeApiBase(r.apiBase),
    ai: r.ai !== false,
    frames: r.frames === true,
    profile: { name: str(p.name), email: str(p.email), phone: str(p.phone), address: str(p.address, 300) },
    phoneRoom: typeof r.phoneRoom === 'string' && PHONE_ROOM.test(r.phoneRoom) ? r.phoneRoom : null,
    calibration: calibrationRecord(r.calibration),
  };
}

function calibrationRecord(v: unknown): CalibrationRecord | null {
  if (!v || typeof v !== 'object') return null;
  const c = v as Record<string, unknown>;
  const fin = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x) && x >= 0;
  if (!fin(c.at) || !fin(c.trials) || !fin(c.hits) || !fin(c.p90Ms) || !fin(c.recommendedMs)) return null;
  return { at: c.at, trials: c.trials, hits: c.hits, p90Ms: c.p90Ms, recommendedMs: c.recommendedMs };
}

/** True when host is an excluded host or one of its subdomains. */
export function isExcluded(host: string, exclusions: readonly string[]): boolean {
  const h = normalizeHost(host);
  if (!h) return false;
  return exclusions.some((e) => {
    const x = normalizeHost(e);
    return x !== '' && (h === x || h.endsWith(`.${x}`));
  });
}
