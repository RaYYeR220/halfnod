import { afterEach, describe, expect, it, vi } from 'vitest';
import { appendEvents, exportDocument, type LogEvent } from '../src/shared/log';
import { DEFAULT_API_BASE, DEFAULT_SETTINGS, isExcluded, normalizeHost, normalizeSettings } from '../src/shared/settings';
import { createSessionLog } from '../src/content/session-log';

describe('settings', () => {
  it('fills in defaults for missing or broken values', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    const s = normalizeSettings({ intervalMs: 'fast', mode: 'other', switches: 3, pressKeys: [], apiBase: 'ftp://x', ai: 'yes' });
    expect(s.intervalMs).toBe(1000);
    expect(s.mode).toBe('halfnod');
    expect(s.ui).toBe('tree');
    expect(s.switches).toBe(1);
    expect(s.pressKeys).toEqual(['Space', 'Enter']);
    expect(s.apiBase).toBe(DEFAULT_API_BASE);
    expect(s.ai).toBe(true);
  });

  it('clamps timing and keeps valid choices', () => {
    const s = normalizeSettings({ intervalMs: 20, longPressMs: 99999, mode: 'rowcol', ui: 'deck', switches: 2, apiBase: 'http://127.0.0.1:3000/' });
    expect(s.ui).toBe('deck');
    expect(normalizeSettings({ ui: 'cards' }).ui).toBe('tree');
    expect(s.intervalMs).toBe(100);
    expect(s.longPressMs).toBe(5000);
    expect(s.mode).toBe('rowcol');
    expect(s.switches).toBe(2);
    expect(s.apiBase).toBe('http://127.0.0.1:3000');
  });

  it('matches excluded sites with their subdomains only', () => {
    expect(normalizeHost('https://www.MyBank.com/login?x=1')).toBe('mybank.com');
    const ex = normalizeSettings({ exclusions: ['https://www.mybank.com', ' health.example ', ''] }).exclusions;
    expect(ex).toEqual(['mybank.com', 'health.example']);
    expect(isExcluded('online.mybank.com', ex)).toBe(true);
    expect(isExcluded('mybank.com', ex)).toBe(true);
    expect(isExcluded('notmybank.com', ex)).toBe(false);
    expect(isExcluded('shop.example', ex)).toBe(false);
  });
});

describe('session log', () => {
  afterEach(() => vi.useRealTimers());

  it('batches events and flushes task boundaries at once', () => {
    vi.useFakeTimers();
    const batches: LogEvent[][] = [];
    let task: string | undefined;
    const log = createSessionLog((b) => batches.push(b), () => ({ host: 'shop.example', task }), { now: () => 42 });
    log.log('press', { t: 1 });
    log.log('step', { index: 2 });
    expect(batches).toEqual([]);
    vi.advanceTimersByTime(2000);
    expect(batches).toHaveLength(1);
    expect(batches[0].map((e) => e.kind)).toEqual(['press', 'step']);
    task = 't1';
    log.log('task-start', { mode: 'halfnod' });
    expect(batches).toHaveLength(2);
    expect(batches[1][0]).toMatchObject({ kind: 'task-start', task: 't1', host: 'shop.example', t: 42 });
  });

  it('keeps the newest events and summarises tasks on export', () => {
    const mk = (kind: LogEvent['kind'], t: number, task?: string): LogEvent => ({ kind, t, host: 'h', ...(task ? { task } : {}) });
    expect(appendEvents([mk('press', 1), mk('press', 2)], [mk('press', 3)], 2).map((e) => e.t)).toEqual([2, 3]);
    const doc = exportDocument([mk('task-start', 10, 'a'), mk('press', 11, 'a'), mk('step', 12, 'a'), mk('select', 13, 'a'), mk('task-stop', 20, 'a'), mk('press', 30)]);
    expect(doc.format).toBe('halfnod-session/2');
    expect(doc.tasks).toEqual([
      {
        task: 'a',
        mode: null,
        ui: null,
        switches: null,
        goalSource: null,
        presses: 1,
        steps: 1,
        selections: 1,
        undos: 0,
        actions: 0,
        start: 10,
        end: 20,
        durationMs: 10,
        completed: true,
      },
    ]);
    expect(doc.events).toHaveLength(6);
  });

  it('summarises each task for the field study: settings, goal source, counts, duration, outcome', () => {
    const ev = (kind: LogEvent['kind'], t: number, task: string, data: Record<string, unknown> = {}): LogEvent => ({ ...data, kind, t, host: 'h', task });
    const doc = exportDocument([
      ev('task-start', 1000, 'a', { mode: 'halfnod', ui: 'tree', switches: 1, intervalMs: 900, goalSource: null }),
      ev('goal', 1100, 'a', { source: 'voice', words: 6 }),
      ev('press', 1200, 'a'),
      ev('press', 1300, 'a'),
      ev('select', 1300, 'a'),
      ev('undo', 1400, 'a'),
      ev('goal', 1450, 'a', { cleared: true }),
      ev('task-stop', 4000, 'a', { completed: true, goalSource: null }),
      ev('task-start', 5000, 'b', { mode: 'rowcol', ui: 'tree', switches: 2, goalSource: 'popup' }),
      ev('step', 5100, 'b'),
      ev('task-stop', 6000, 'b', { completed: false }),
      ev('task-start', 7000, 'c', { mode: 'halfnod', ui: 'deck', switches: 1, goalSource: 'typed' }),
      ev('press', 7100, 'c'),
    ]);
    expect(doc.tasks.map((t) => [t.task, t.mode, t.ui, t.goalSource, t.presses, t.steps, t.selections, t.undos, t.durationMs, t.completed])).toEqual([
      ['a', 'halfnod', 'tree', 'voice', 2, 0, 1, 1, 3000, true],
      ['b', 'rowcol', 'tree', 'popup', 0, 1, 0, 0, 1000, false],
      ['c', 'halfnod', 'deck', 'typed', 1, 0, 0, 0, null, false],
    ]);
  });
});
