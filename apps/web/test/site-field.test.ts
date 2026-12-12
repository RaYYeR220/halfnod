import { describe, expect, it } from 'vitest';
import { exportDocument, type LogEvent } from '../../extension/src/shared/log';
import { exportDocument as exportLatency, sampleOf } from '../src/app/switch/latency/samples';
import type { HostPress } from '../src/lib/rtc';
import { median, parseField, parseLatency, parseSession } from '../src/lib/site/field';

interface RunSpec {
  id: string;
  host: string;
  mode: 'rowcol' | 'halfnod' | 'other';
  steps: number;
  presses: number;
  seconds: number;
  completed?: boolean;
  open?: boolean;
  intervalMs?: number;
}

/** A session file exactly as the extension exports it. */
function session(runs: RunSpec[]): unknown {
  let t = 1_000_000;
  const log: LogEvent[] = [];
  for (const r of runs) {
    const base = { host: r.host, task: r.id };
    log.push({ t, kind: 'task-start', mode: r.mode, ui: 'tree', switches: 1, intervalMs: r.intervalMs ?? 850, goalSource: null, ...base });
    if (r.mode === 'halfnod') log.push({ t: t + 10, kind: 'goal', source: 'phone', words: 8, ...base });
    for (let i = 0; i < r.steps; i++) log.push({ t: t + 20 + i, kind: 'step', index: i, ...base });
    for (let i = 0; i < r.presses; i++) log.push({ t: t + 30 + i, kind: 'press', ...base });
    t += r.seconds * 1000;
    if (!r.open) log.push({ t, kind: 'task-stop', completed: r.completed ?? true, ...base });
    t += 5_000;
  }
  return JSON.parse(JSON.stringify(exportDocument(log, Date.UTC(2026, 11, 12, 18, 0))));
}

const PAIR: RunSpec[] = [
  { id: 'a1', host: 'en.wikipedia.org', mode: 'rowcol', steps: 70, presses: 24, seconds: 92.4 },
  { id: 'a2', host: 'en.wikipedia.org', mode: 'halfnod', steps: 12, presses: 9, seconds: 31 },
];

describe('field sessions', () => {
  it('has nothing to show without files', () => {
    expect(parseField([])).toEqual({ field: null, phone: null });
    expect(parseField([{ name: 'notes.json', json: { hello: 1 } }])).toEqual({ field: null, phone: null });
  });

  it('reads runs, the site and the time per item from an exported session', () => {
    const s = parseSession({ name: 's.json', json: session(PAIR) });
    expect(s?.exportedAt).toBe('2026-12-12T18:00:00.000Z');
    expect(s?.runs).toEqual([
      { id: 'a1', host: 'en.wikipedia.org', mode: 'rowcol', completed: true, steps: 70, presses: 24, seconds: 92.4, intervalMs: 850, goalFrom: null },
      { id: 'a2', host: 'en.wikipedia.org', mode: 'halfnod', completed: true, steps: 12, presses: 9, seconds: 31, intervalMs: 850, goalFrom: 'phone' },
    ]);
  });

  it('leaves out runs that were never ended and modes it does not know', () => {
    const s = parseSession({
      name: 's.json',
      json: session([...PAIR, { id: 'a3', host: 'arxiv.org', mode: 'rowcol', steps: 3, presses: 1, seconds: 4, open: true }, { id: 'a4', host: 'arxiv.org', mode: 'other', steps: 3, presses: 1, seconds: 4 }]),
    });
    expect(s?.runs.map((r) => r.id)).toEqual(['a1', 'a2']);
  });

  it('compares only sites finished in both modes, last run of each', () => {
    const { field } = parseField([
      {
        name: 's.json',
        json: session([
          { id: 'w0', host: 'en.wikipedia.org', mode: 'rowcol', steps: 200, presses: 60, seconds: 300, completed: false },
          ...PAIR,
          { id: 'b1', host: 'bbc.co.uk', mode: 'halfnod', steps: 40, presses: 20, seconds: 61 },
          { id: 'b2', host: 'bbc.co.uk', mode: 'rowcol', steps: 90, presses: 30, seconds: 480, completed: false },
          { id: 'x1', host: 'arxiv.org', mode: 'rowcol', steps: 50, presses: 26, seconds: 60 },
          { id: 'x2', host: 'arxiv.org', mode: 'halfnod', steps: 14, presses: 11, seconds: 21 },
        ]),
      },
    ]);
    expect(field?.runs).toBe(7);
    expect(field?.completed).toBe(5);
    expect(field?.sessions[0].sites.map((s) => s.host)).toEqual(['en.wikipedia.org', 'bbc.co.uk', 'arxiv.org']);
    expect(field?.sessions[0].sites[0].rowcol?.id).toBe('a1');
    expect(field?.both).toEqual({
      sites: 2,
      rowcol: { steps: 120, presses: 50, seconds: 152.4, medianSeconds: 76.2, medianPresses: 25 },
      halfnod: { steps: 26, presses: 20, seconds: 52, medianSeconds: 26, medianPresses: 10 },
    });
  });

  it('names one time per item only when the whole session used it', () => {
    const interval = (runs: RunSpec[]) => parseField([{ name: 's.json', json: session(runs) }]).field?.sessions[0].intervalMs;
    expect(interval(PAIR)).toBe(850);
    expect(interval([PAIR[0], { ...PAIR[1], intervalMs: 1200 }])).toBeNull();
  });

  it('reads the phone latency file the latency page saves', () => {
    const press = (lagMs: number): HostPress => ({ tPress: 10_000, tPhone: 14_000, arrival: 10_000 + lagMs, lagMs, seq: 1, synced: true, clamped: false, offsetMs: 4000, rttMs: lagMs * 2 });
    const doc = exportLatency([8, 10, 12, 40].map((l, i) => sampleOf(press(l), i + 1, 9_700)), new Date('2026-12-12T17:00:00Z'), 'test');
    const file = { name: 'phone.json', json: JSON.parse(JSON.stringify(doc)) as unknown };
    expect(parseLatency(file)).toEqual({
      file: 'phone.json',
      recordedAt: '2026-12-12T17:00:00.000Z',
      presses: 4,
      lagMs: { median: 10, p90: 40 },
      rttMs: { median: 20, p90: 80 },
      reactionMs: { median: 300, p90: 300 },
    });
    expect(parseSession(file)).toBeNull();
    expect(parseField([file]).field).toBeNull();
    expect(parseField([file]).phone).toHaveLength(1);
    expect(parseLatency({ name: 'empty.json', json: exportLatency([], new Date(), 'test') })).toBeNull();
  });

  it('takes the middle of an even list', () => {
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(() => median([])).toThrow();
  });
});
