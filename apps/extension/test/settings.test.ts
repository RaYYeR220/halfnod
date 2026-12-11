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
    log.log('task-start', { goal: 'buy boots' });
    expect(batches).toHaveLength(2);
    expect(batches[1][0]).toMatchObject({ kind: 'task-start', task: 't1', host: 'shop.example', t: 42 });
  });

  it('keeps the newest events and summarises tasks on export', () => {
    const mk = (kind: LogEvent['kind'], t: number, task?: string): LogEvent => ({ kind, t, host: 'h', ...(task ? { task } : {}) });
    expect(appendEvents([mk('press', 1), mk('press', 2)], [mk('press', 3)], 2).map((e) => e.t)).toEqual([2, 3]);
    const doc = exportDocument([mk('task-start', 10, 'a'), mk('press', 11, 'a'), mk('step', 12, 'a'), mk('select', 13, 'a'), mk('task-stop', 20, 'a'), mk('press', 30)]);
    expect(doc.tasks).toEqual([{ task: 'a', goal: null, start: 10, end: 20, presses: 1, steps: 1, selections: 1, undos: 0, actions: 0 }]);
    expect(doc.events).toHaveLength(6);
  });
});
