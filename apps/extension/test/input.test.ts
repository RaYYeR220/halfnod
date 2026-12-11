import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachInput, type InputConfig } from '../src/content/input';

let cfg: InputConfig;
let active: boolean;
let passThrough: boolean;
let calls: string[];
let detach: () => void;

function key(type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent {
  const e = new KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : code, bubbles: true, cancelable: true, composed: true, ...init });
  target.dispatchEvent(e);
  return e;
}

beforeEach(() => {
  vi.useFakeTimers();
  cfg = { switches: 1, pressKeys: ['Space', 'Enter'], nextKeys: ['Tab'], longPressMs: 1200 };
  active = true;
  passThrough = false;
  calls = [];
  document.body.innerHTML = '';
  detach = attachInput(
    window,
    () => cfg,
    { active: () => active, passThrough: () => passThrough },
    {
      press: (t) => calls.push(`press@${Math.round(t)}`),
      next: () => calls.push('next'),
      back: () => calls.push('back'),
      toggle: () => calls.push('toggle'),
    },
  );
});

afterEach(() => {
  detach();
  vi.useRealTimers();
});

describe('switch input', () => {
  it('turns a short Space press into a press at keydown time and swallows the keys', () => {
    const down = key('keydown', 'Space', {});
    const up = key('keyup', 'Space');
    expect(calls).toEqual([`press@${Math.round(down.timeStamp)}`]);
    expect(down.defaultPrevented).toBe(true);
    expect(up.defaultPrevented).toBe(true);
  });

  it('turns a long press into back, without a press', () => {
    key('keydown', 'Enter');
    vi.advanceTimersByTime(1250);
    key('keyup', 'Enter');
    expect(calls).toEqual(['back']);
  });

  it('ignores auto-repeat while held', () => {
    key('keydown', 'Space');
    key('keydown', 'Space', { repeat: true });
    key('keydown', 'Space', { repeat: true });
    key('keyup', 'Space');
    expect(calls).toHaveLength(1);
  });

  it('leaves every key alone while Halfnod is off', () => {
    active = false;
    const down = key('keydown', 'Space');
    key('keyup', 'Space');
    expect(calls).toEqual([]);
    expect(down.defaultPrevented).toBe(false);
  });

  it('lets Space through to a field while paused by the user', () => {
    passThrough = true;
    const area = document.createElement('textarea');
    document.body.append(area);
    const down = key('keydown', 'Space', {}, area);
    key('keyup', 'Space', {}, area);
    expect(calls).toEqual([]);
    expect(down.defaultPrevented).toBe(false);
  });

  it('does not touch shortcuts with modifiers or other keys', () => {
    const e1 = key('keydown', 'Space', { ctrlKey: true });
    const e2 = key('keydown', 'KeyA');
    expect(calls).toEqual([]);
    expect(e1.defaultPrevented || e2.defaultPrevented).toBe(false);
  });

  it('uses Tab to move and Space to select with two switches', () => {
    cfg = { ...cfg, switches: 2 };
    const tab = key('keydown', 'Tab');
    key('keyup', 'Tab');
    key('keydown', 'Space');
    key('keyup', 'Space');
    expect(calls[0]).toBe('next');
    expect(calls[1]).toMatch(/^press@/);
    expect(tab.defaultPrevented).toBe(true);
  });

  it('leaves Tab alone with one switch', () => {
    const tab = key('keydown', 'Tab');
    expect(tab.defaultPrevented).toBe(false);
    expect(calls).toEqual([]);
  });

  it('toggles on Alt+Shift+H even while off', () => {
    active = false;
    const e = key('keydown', 'KeyH', { altKey: true, shiftKey: true });
    expect(calls).toEqual(['toggle']);
    expect(e.defaultPrevented).toBe(true);
  });

  it('forgets a held key when the window loses focus', () => {
    key('keydown', 'Space');
    window.dispatchEvent(new Event('blur'));
    vi.advanceTimersByTime(2000);
    key('keyup', 'Space');
    expect(calls).toEqual([]);
  });
});
