import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScanItem } from '@halfnod/engine';
import { createStepScanner } from '../src/content/step-scanner';
import { settle } from '../src/content/settle';

const leaf = (id: string): ScanItem => ({ id, kind: 'element', label: id });
const menu: ScanItem[] = [leaf('a'), { id: 'g', kind: 'group', label: 'g', children: [leaf('g1'), leaf('g2')] }, leaf('c')];

describe('step scanner (two switches)', () => {
  it('moves only on next and selects what is highlighted', () => {
    const s = createStepScanner({ now: () => 0 });
    s.load(menu);
    expect(s.state().index).toBe(0);
    s.next();
    s.next();
    expect(s.press(0).selected?.id).toBe('c');
    expect(s.state()).toMatchObject({ index: 0, path: [] });
  });

  it('descends into groups and goes back to the group it left', () => {
    const s = createStepScanner({ now: () => 0 });
    s.load(menu);
    s.next();
    expect(s.press(0)).toMatchObject({ descended: true });
    expect(s.state().path).toEqual(['g']);
    s.next();
    expect(s.state().level[s.state().index].id).toBe('g2');
    expect(s.back()).toBe('up');
    expect(s.state()).toMatchObject({ index: 1, path: [] });
    expect(s.back()).toBe('undo');
  });

  it('wraps around and resumes from pause without selecting', () => {
    const s = createStepScanner({ now: () => 0 });
    s.load(menu);
    s.next();
    s.next();
    s.next();
    expect(s.state().index).toBe(0);
    s.pause();
    expect(s.press(0).selected).toBeNull();
    expect(s.state().paused).toBe(false);
  });
});

describe('settle', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('waits for the DOM to be quiet for 300 ms', async () => {
    document.body.innerHTML = '<div id="x"></div>';
    let result: string | null = null;
    void settle(document).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(200);
    document.getElementById('x')!.textContent = 'changed';
    await vi.advanceTimersByTimeAsync(200);
    expect(result).toBeNull();
    await vi.advanceTimersByTimeAsync(150);
    expect(result).toBe('quiet');
  });

  it('gives up on pages that never stop changing', async () => {
    let result: string | null = null;
    const timer = setInterval(() => (document.body.dataset.tick = String(Math.random())), 100);
    void settle(document, { maxMs: 1000 }).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(1100);
    clearInterval(timer);
    expect(result).toBe('timeout');
  });

  it('ignores changes to the overlay host', async () => {
    const host = document.createElement('halfnod-overlay');
    document.body.append(host);
    let result: string | null = null;
    void settle(document, { ignore: host }).then((r) => (result = r));
    const timer = setInterval(() => host.setAttribute('data-n', String(Math.random())), 50);
    await vi.advanceTimersByTimeAsync(400);
    clearInterval(timer);
    expect(result).toBe('quiet');
  });

  it('stops waiting when the page unloads', async () => {
    let result: string | null = null;
    void settle(document).then((r) => (result = r));
    window.dispatchEvent(new Event('pagehide'));
    await vi.advanceTimersByTimeAsync(0);
    expect(result).toBe('navigated');
  });
});
