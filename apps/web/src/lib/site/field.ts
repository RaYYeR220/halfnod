/**
 * Reads the files of a field session (field/sessions/*.json): session logs exported by the extension
 * (`halfnod-session/2`) and phone latency files from /switch/latency (`halfnod-phone-latency`).
 * Pure functions: scripts/site-data.ts does the reading, the site renders the result.
 */

export type FieldMode = 'rowcol' | 'halfnod';

export interface FieldRun {
  id: string;
  host: string;
  mode: FieldMode;
  completed: boolean;
  steps: number;
  presses: number;
  seconds: number;
  /** The time per item the scan ran at, set from the timing check. */
  intervalMs: number | null;
  /** How the goal was given: phone, typed, … or null. */
  goalFrom: string | null;
}

export interface FieldSite {
  host: string;
  /** The last run of each mode on this site. */
  rowcol: FieldRun | null;
  halfnod: FieldRun | null;
}

export interface FieldSession {
  file: string;
  exportedAt: string | null;
  intervalMs: number | null;
  sites: FieldSite[];
}

export interface ModeTotals {
  steps: number;
  presses: number;
  seconds: number;
  medianSeconds: number;
  medianPresses: number;
}

export interface FieldResults {
  sessions: FieldSession[];
  /** Every run that was ended, over all sessions, and how many of them were finished rather than given up. */
  runs: number;
  completed: number;
  /** Sites finished in both modes (last run per site and mode, over all sessions): the only ones compared. */
  both: { sites: number; rowcol: ModeTotals; halfnod: ModeTotals } | null;
}

export interface PhoneLatency {
  file: string;
  recordedAt: string | null;
  presses: number;
  lagMs: { median: number | null; p90: number | null };
  rttMs: { median: number | null; p90: number | null };
  reactionMs: { median: number | null; p90: number | null };
}

export interface FieldFile {
  name: string;
  json: unknown;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : null);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const round1 = (x: number): number => Math.round(x * 10) / 10;

export function median(xs: readonly number[]): number {
  if (xs.length === 0) throw new Error('median of nothing');
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Runs grouped by site, the last run of each mode. */
export function bySite(runs: readonly FieldRun[]): FieldSite[] {
  const last = (host: string, mode: FieldMode) => runs.filter((r) => r.host === host && r.mode === mode).at(-1) ?? null;
  return [...new Set(runs.map((r) => r.host))].map((host) => ({ host, rowcol: last(host, 'rowcol'), halfnod: last(host, 'halfnod') }));
}

/** One exported session log; null when the file is something else. Runs that were never ended are left out. */
export function parseSession({ name, json }: FieldFile): { file: string; exportedAt: string | null; runs: FieldRun[] } | null {
  const doc = obj(json);
  if (!doc || !str(doc.format)?.startsWith('halfnod-session/')) return null;
  const starts = new Map<string, Obj>();
  for (const raw of list(doc.events)) {
    const e = obj(raw);
    const id = e && str(e.task);
    if (e && id && e.kind === 'task-start') starts.set(id, e);
  }
  const runs: FieldRun[] = [];
  for (const raw of list(doc.tasks)) {
    const t = obj(raw);
    const id = t && str(t.task);
    const ms = t && num(t.durationMs);
    if (!t || !id || ms === null || (t.mode !== 'rowcol' && t.mode !== 'halfnod')) continue;
    const start = starts.get(id);
    runs.push({
      id,
      host: str(start?.host) ?? 'unknown site',
      mode: t.mode,
      completed: t.completed === true,
      steps: num(t.steps) ?? 0,
      presses: num(t.presses) ?? 0,
      seconds: round1(ms / 1000),
      intervalMs: num(start?.intervalMs),
      goalFrom: str(t.goalSource),
    });
  }
  return { file: name, exportedAt: str(doc.exportedAt), runs };
}

/** One phone latency file; null when the file is something else or holds no presses. */
export function parseLatency({ name, json }: FieldFile): PhoneLatency | null {
  const doc = obj(json);
  if (!doc || doc.kind !== 'halfnod-phone-latency') return null;
  const s = obj(doc.summary);
  const n = num(s?.n);
  if (!s || !n) return null;
  const spread = (v: unknown) => ({ median: num(obj(v)?.median), p90: num(obj(v)?.p90) });
  return { file: name, recordedAt: str(doc.recordedAt), presses: n, lagMs: spread(s.lagMs), rttMs: spread(s.rttMs), reactionMs: spread(s.reactionMs) };
}

function totals(runs: readonly FieldRun[]): ModeTotals {
  const sum = (f: (r: FieldRun) => number) => round1(runs.reduce((a, r) => a + f(r), 0));
  return {
    steps: sum((r) => r.steps),
    presses: sum((r) => r.presses),
    seconds: sum((r) => r.seconds),
    medianSeconds: round1(median(runs.map((r) => r.seconds))),
    medianPresses: round1(median(runs.map((r) => r.presses))),
  };
}

/** The time per item a set of runs shares; null when they differ (the protocol keeps it fixed for a session). */
function sharedInterval(runs: readonly FieldRun[]): number | null {
  const seen = new Set(runs.map((r) => r.intervalMs));
  return seen.size === 1 ? [...seen][0] : null;
}

/** Everything the site shows about field sessions; both parts are null until there are files. */
export function parseField(files: readonly FieldFile[]): { field: FieldResults | null; phone: PhoneLatency[] | null } {
  const logs = files.flatMap((f) => parseSession(f) ?? []).filter((s) => s.runs.length > 0);
  const phone = files.flatMap((f) => parseLatency(f) ?? []);
  const latency = phone.length ? phone : null;
  if (logs.length === 0) return { field: null, phone: latency };
  const runs = logs.flatMap((s) => s.runs);
  const pairs = bySite(runs).flatMap((s) => (s.rowcol?.completed && s.halfnod?.completed ? [{ rowcol: s.rowcol, halfnod: s.halfnod }] : []));
  return {
    field: {
      sessions: logs.map((s) => ({ file: s.file, exportedAt: s.exportedAt, intervalMs: sharedInterval(s.runs), sites: bySite(s.runs) })),
      runs: runs.length,
      completed: runs.filter((r) => r.completed).length,
      both: pairs.length ? { sites: pairs.length, rowcol: totals(pairs.map((p) => p.rowcol)), halfnod: totals(pairs.map((p) => p.halfnod)) } : null,
    },
    phone: latency,
  };
}
