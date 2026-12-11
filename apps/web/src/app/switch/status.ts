import type { RemoteStatus } from '../../lib/rtc';

export const NO_PAIRING = 'Open the pairing link from Halfnod on your computer';

/**
 * The phone's status line. `text` is what screen readers announce (it changes only with the state);
 * `detail` (the delay, a retry note) is shown next to it without being announced each time it moves.
 */
export function switchStatus(s: RemoteStatus | null): { text: string; detail: string | null; live: boolean } {
  if (!s || s.state === 'ended') return { text: NO_PAIRING, detail: null, live: false };
  if (s.error === 'unsupported') return { text: 'This browser cannot connect. Try Chrome or Safari.', detail: null, live: false };
  const note = s.error === 'full' ? 'pairing service busy, retrying' : s.error === 'offline' ? 'no connection, retrying' : null;
  switch (s.state) {
    case 'connected':
      return { text: 'Connected', detail: s.oneWayMs === null ? null : `${s.oneWayMs} ms`, live: true };
    case 'connecting':
      return { text: 'Connecting…', detail: note, live: false };
    case 'reconnecting':
    case 'paused':
      return { text: 'Reconnecting…', detail: note, live: false };
  }
}
