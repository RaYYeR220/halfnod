import type { HostState, HostStatus } from 'web/rtc';

/** storage.session key of the phone link's status (written by the background, read by popup and options). */
export const PHONE_KEY = 'phone';

export type PhoneState = 'off' | HostState;

/**
 * What pages need to know: connected, dropped after having been connected (scanning pauses, keyboard
 * still works), or not in use.
 */
export type PhoneLink = 'connected' | 'disconnected' | 'off';

export interface PhoneStatus extends Omit<HostStatus, 'state'> {
  state: PhoneState;
  link: PhoneLink;
}

export const PHONE_OFF: PhoneStatus = Object.freeze({
  state: 'off',
  link: 'off',
  oneWayMs: null,
  offsetMs: null,
  syncedAt: null,
  error: null,
}) as PhoneStatus;

/** Messages from the background to the offscreen document that owns the peer connection. */
export type OffscreenRequest =
  | { target: 'offscreen'; type: 'phone-start'; room: string; base: string }
  | { target: 'offscreen'; type: 'phone-stop'; unpair: boolean };

/** The link a new host state means, given the previous one: renegotiating after a drop is still a drop. */
export function nextLink(prev: PhoneLink, state: PhoneState): PhoneLink {
  switch (state) {
    case 'connected':
      return 'connected';
    case 'disconnected':
      return 'disconnected';
    case 'off':
    case 'stopped':
      return 'off';
    case 'waiting':
    case 'connecting':
      return prev === 'off' ? 'off' : 'disconnected';
  }
}

export function normalizePhoneStatus(v: unknown): PhoneStatus {
  if (!v || typeof v !== 'object') return { ...PHONE_OFF };
  const r = v as Record<string, unknown>;
  const states: PhoneState[] = ['off', 'waiting', 'connecting', 'connected', 'disconnected', 'stopped'];
  const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  const state = states.includes(r.state as PhoneState) ? (r.state as PhoneState) : 'off';
  const link: PhoneLink = r.link === 'connected' || r.link === 'disconnected' ? r.link : 'off';
  const error = r.error === 'full' || r.error === 'offline' || r.error === 'unsupported' ? r.error : null;
  return { state, link, oneWayMs: num(r.oneWayMs), offsetMs: num(r.offsetMs), syncedAt: num(r.syncedAt), error };
}

export const PHONE_DOWN_TEXT = 'Phone disconnected — keyboard still works';

/**
 * Status line for the popup and options. `text` is announced to screen readers when it changes;
 * `detail` (the delay estimate, refreshed every 30 s) is shown without being announced.
 */
export function phoneStatusText(s: PhoneStatus): { text: string; detail: string | null } {
  const note =
    s.error === 'full'
      ? 'The pairing service is busy; it keeps trying.'
      : s.error === 'offline'
        ? 'The pairing service cannot be reached; it keeps trying.'
        : s.error === 'unsupported'
          ? 'This browser cannot open the phone link.'
          : null;
  switch (s.state) {
    case 'off':
      return { text: 'No phone paired.', detail: null };
    case 'stopped':
      return { text: 'Phone switch stopped.', detail: null };
    case 'connected':
      return { text: 'Phone connected', detail: s.oneWayMs === null ? null : `${s.oneWayMs} ms one-way est.` };
    case 'disconnected':
      return { text: PHONE_DOWN_TEXT, detail: note };
    case 'waiting':
    case 'connecting':
      if (s.link === 'disconnected') return { text: PHONE_DOWN_TEXT, detail: note ?? 'Reconnecting…' };
      return { text: s.state === 'waiting' ? 'Waiting for the phone: scan the code with it.' : 'Phone connecting…', detail: note };
  }
}
