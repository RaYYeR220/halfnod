import { describe, expect, it } from 'vitest';
import { nextLink, normalizePhoneStatus, PHONE_DOWN_TEXT, PHONE_OFF, phoneStatusText, type PhoneStatus } from '../src/shared/phone';
import { normalizeSettings } from '../src/shared/settings';

const status = (patch: Partial<PhoneStatus>): PhoneStatus => ({ ...PHONE_OFF, ...patch });

describe('phone link state', () => {
  it('treats renegotiating after a drop as still dropped', () => {
    expect(nextLink('off', 'waiting')).toBe('off');
    expect(nextLink('off', 'connecting')).toBe('off');
    expect(nextLink('off', 'connected')).toBe('connected');
    expect(nextLink('connected', 'disconnected')).toBe('disconnected');
    expect(nextLink('disconnected', 'connecting')).toBe('disconnected');
    expect(nextLink('connected', 'connecting')).toBe('disconnected');
    expect(nextLink('disconnected', 'connected')).toBe('connected');
    expect(nextLink('disconnected', 'stopped')).toBe('off');
    expect(nextLink('connected', 'off')).toBe('off');
  });

  it('reads whatever is stored as a valid status', () => {
    expect(normalizePhoneStatus(undefined)).toEqual(PHONE_OFF);
    expect(normalizePhoneStatus({ state: 'connected', link: 'connected', oneWayMs: 18, offsetMs: 12.5, syncedAt: 5, error: 'nope' })).toEqual({
      state: 'connected',
      link: 'connected',
      oneWayMs: 18,
      offsetMs: 12.5,
      syncedAt: 5,
      error: null,
    });
    expect(normalizePhoneStatus({ state: 'teleporting', oneWayMs: 'x' })).toMatchObject({ state: 'off', oneWayMs: null });
  });
});

describe('phone status line', () => {
  it('reads as the popup and options show it', () => {
    expect(phoneStatusText(PHONE_OFF).text).toBe('No phone paired.');
    expect(phoneStatusText(status({ state: 'waiting' })).text).toMatch(/scan the code/);
    const on = phoneStatusText(status({ state: 'connected', link: 'connected', oneWayMs: 18 }));
    expect(`${on.text} · ${on.detail}`).toBe('Phone connected · 18 ms one-way est.');
    expect(phoneStatusText(status({ state: 'disconnected', link: 'disconnected' })).text).toBe(PHONE_DOWN_TEXT);
    expect(PHONE_DOWN_TEXT).toBe('Phone disconnected — keyboard still works');
    expect(phoneStatusText(status({ state: 'connecting', link: 'disconnected' }))).toEqual({ text: PHONE_DOWN_TEXT, detail: 'Reconnecting…' });
    expect(phoneStatusText(status({ state: 'waiting', link: 'disconnected', error: 'full' })).detail).toMatch(/busy/);
  });
});

describe('phone settings', () => {
  it('keeps a valid pairing room and the last timing check', () => {
    const room = 'abcdefghijklmnopqrstuvwxyz';
    const calibration = { at: 1, trials: 12, hits: 11, p90Ms: 600, recommendedMs: 850 };
    expect(normalizeSettings({ phoneRoom: room, calibration })).toMatchObject({ phoneRoom: room, calibration });
    expect(normalizeSettings({ phoneRoom: 'ABC', calibration: { at: 'yesterday' } })).toMatchObject({ phoneRoom: null, calibration: null });
    expect(normalizeSettings({}).phoneRoom).toBeNull();
  });
});
