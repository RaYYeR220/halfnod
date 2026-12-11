import type { HostPress, HostStatus } from '../../../lib/rtc';

export const SAMPLE_TARGET = 50;

/** One phone press as measured on the computer; times are epoch ms on the computer's clock unless named tPhone. */
export interface LatencySample {
  i: number;
  /** The press on the phone's clock. */
  tPhone: number;
  /** The same press moved onto this computer's clock with the last clock sync. */
  tPress: number;
  arrival: number;
  /** arrival − tPress: how late the press reached this computer. */
  lagMs: number;
  rttMs: number | null;
  offsetMs: number | null;
  synced: boolean;
  clamped: boolean;
  /** When the target lit up last, and how long after that the person pressed. */
  flashAt: number | null;
  reactionMs: number | null;
}

const r1 = (x: number): number => Math.round(x * 10) / 10;
/** A press this long after the target lit is not an answer to that flash. */
const REACTION_MAX_MS = 2000;

export function sampleOf(p: HostPress, i: number, flashAt: number | null): LatencySample {
  const reaction = flashAt === null ? null : p.tPress - flashAt;
  return {
    i,
    tPhone: r1(p.tPhone),
    tPress: r1(p.tPress),
    arrival: r1(p.arrival),
    lagMs: r1(p.lagMs),
    rttMs: p.rttMs === null ? null : r1(p.rttMs),
    offsetMs: p.offsetMs === null ? null : r1(p.offsetMs),
    synced: p.synced,
    clamped: p.clamped,
    flashAt: flashAt === null ? null : r1(flashAt),
    reactionMs: reaction !== null && reaction >= 0 && reaction <= REACTION_MAX_MS ? r1(reaction) : null,
  };
}

/** Nearest-rank quantile (q in (0, 1]); null for no data. */
export function quantile(xs: readonly number[], q: number): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

export interface Spread {
  median: number | null;
  p90: number | null;
}

function spread(xs: (number | null)[]): Spread {
  const v = xs.filter((x): x is number => x !== null && Number.isFinite(x));
  return { median: quantile(v, 0.5), p90: quantile(v, 0.9) };
}

export interface LatencySummary {
  n: number;
  lagMs: Spread;
  rttMs: Spread;
  reactionMs: Spread;
  unsynced: number;
  clamped: number;
}

export function summarize(samples: readonly LatencySample[]): LatencySummary {
  return {
    n: samples.length,
    lagMs: spread(samples.map((s) => s.lagMs)),
    rttMs: spread(samples.map((s) => s.rttMs)),
    reactionMs: spread(samples.map((s) => s.reactionMs)),
    unsynced: samples.filter((s) => !s.synced).length,
    clamped: samples.filter((s) => s.clamped).length,
  };
}

export function hostStatusText(s: HostStatus | null): string {
  if (!s) return 'Starting…';
  const note = s.error === 'full' ? ' Pairing service busy, retrying.' : s.error === 'offline' ? ' No connection to the pairing service, retrying.' : '';
  switch (s.state) {
    case 'waiting':
      return `Waiting for the phone. Scan the code with it.${note}`;
    case 'connecting':
      return `Phone connecting…${note}`;
    case 'connected':
      return s.oneWayMs === null ? 'Phone connected' : `Phone connected · ${s.oneWayMs} ms one-way est.`;
    case 'disconnected':
      return `Phone disconnected. It reconnects by itself when its screen is on.${note}`;
    case 'stopped':
      return 'Stopped.';
  }
}

export function exportDocument(samples: readonly LatencySample[], at: Date, userAgent: string): Record<string, unknown> {
  return {
    kind: 'halfnod-phone-latency',
    version: 1,
    recordedAt: at.toISOString(),
    userAgent,
    method:
      'Phone presses over a WebRTC data channel. lagMs = arrival − press time moved onto this clock by an 8-ping sync (median offset of the 4 quickest pings, every 30 s). reactionMs = press − target lit.',
    summary: summarize(samples),
    samples,
  };
}
