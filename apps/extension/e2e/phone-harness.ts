import { createRemote, roomFromHash, type RemoteStatus } from 'web/rtc';

/**
 * Test stand-in for the /switch page: the same link code, driven from the test. press(delayMs) stamps
 * the press now and sends it later, as a slow network would deliver it.
 */
export interface PhoneHandle {
  status: RemoteStatus | null;
  press(delayMs?: number): number;
  pause(): void;
  resume(): void;
}

declare global {
  interface Window {
    phone: PhoneHandle;
  }
}

const room = roomFromHash(location.hash);
if (!room) throw new Error('no room in the link');
const remote = createRemote({
  base: location.origin,
  room,
  onStatus: (s) => {
    window.phone.status = s;
    document.body.dataset.state = s.state;
  },
});

window.phone = {
  status: remote.status(),
  press(delayMs = 0) {
    const t = performance.timeOrigin + performance.now();
    if (delayMs > 0) setTimeout(() => remote.press(t), delayMs);
    else remote.press(t);
    return t;
  },
  pause: () => remote.pause(),
  resume: () => remote.resume(),
};
