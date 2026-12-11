'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { createRemote, isPairingRoom, roomFromHash, type Remote, type RemoteStatus } from '../../lib/rtc';
import { switchStatus } from './status';
import { VoiceBar } from './voice-bar';

const ROOM_KEY = 'halfnod.switch.room';
/** Two presses closer than this are one shaky press. */
const DEBOUNCE_MS = 150;
/** A click this soon after a pointerdown or key press is the same press (screen readers send only the click). */
const SAME_PRESS_MS = 1000;

type View = { room: false } | { room: true; status: RemoteStatus };

/** An event's time as epoch ms on this page's clock, falling back to now for browsers with coarse timestamps. */
function eventTime(ts: number): number {
  const now = performance.now();
  return performance.timeOrigin + (ts > 0 && ts <= now + 1 && now - ts < 1000 ? ts : now);
}

function buzz(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // no vibration here
  }
}

function storedRoom(fromHash: string | null): string | null {
  try {
    if (fromHash) {
      localStorage.setItem(ROOM_KEY, fromHash);
      return fromHash;
    }
    const saved = localStorage.getItem(ROOM_KEY);
    return isPairingRoom(saved) ? saved : null;
  } catch {
    return fromHash;
  }
}

export function SwitchApp() {
  const [view, setView] = useState<View | null>(null);
  const [pulse, setPulse] = useState(0);
  const [missed, setMissed] = useState(false);
  const remote = useRef<Remote | null>(null);
  const lastPress = useRef(-Infinity);
  const lastDown = useRef(-Infinity);
  const lockRef = useRef<(() => Promise<void>) | null>(null);

  useEffect(() => {
    const room = storedRoom(roomFromHash(location.hash));
    if (!room) {
      setView({ room: false });
      return;
    }
    const r = createRemote({ base: location.origin, room, onStatus: (status) => setView({ room: true, status }) });
    remote.current = r;
    setView({ room: true, status: r.status() });

    let wake: WakeLockSentinel | null = null;
    const lock = async (): Promise<void> => {
      if (wake || document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return;
      try {
        wake = await navigator.wakeLock.request('screen');
        wake.addEventListener('release', () => {
          wake = null;
        });
      } catch {
        // not allowed right now (battery saver, no user gesture yet); tried again on the next press
      }
    };
    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') {
        r.resume();
        void lock();
      } else r.pause();
    };
    const onPageHide = (e: PageTransitionEvent): void => (e.persisted ? r.pause() : r.stop());
    const onPageShow = (e: PageTransitionEvent): void => {
      if (e.persisted) r.resume();
    };
    // Opening a new pairing link in this tab starts over with its room.
    const onHash = (): void => {
      if (roomFromHash(location.hash) && roomFromHash(location.hash) !== room) location.reload();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('hashchange', onHash);
    void lock();
    lockRef.current = lock;
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('hashchange', onHash);
      lockRef.current = null;
      r.stop();
      remote.current = null;
      void wake?.release().catch(() => undefined);
    };
  }, []);

  const fire = (t: number): void => {
    const now = performance.now();
    if (now - lastPress.current < DEBOUNCE_MS) return;
    lastPress.current = now;
    const sent = remote.current?.press(t) ?? false;
    // One short buzz: sent. Two: not connected, the press went nowhere.
    buzz(sent ? 30 : [30, 60, 30]);
    setMissed(!sent);
    setPulse((p) => p + 1);
    void lockRef.current?.();
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>): void => {
    if (!e.isPrimary || e.button > 0) return;
    lastDown.current = performance.now();
    fire(eventTime(e.nativeEvent.timeStamp));
  };

  const onClick = (e: { nativeEvent: Event }): void => {
    if (performance.now() - lastDown.current < SAME_PRESS_MS) return;
    fire(eventTime(e.nativeEvent.timeStamp));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    lastDown.current = performance.now();
    if (!e.repeat) fire(eventTime(e.nativeEvent.timeStamp));
  };

  const onKeyUp = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === ' ' || e.key === 'Enter') e.preventDefault();
  };

  const status = view?.room ? view.status : null;
  const line = view === null ? { text: 'Starting…', detail: null, live: false } : switchStatus(status);
  const paired = view?.room === true && status?.state !== 'ended';

  return (
    <main className="sw" data-state={view === null ? 'starting' : view.room ? (status?.state ?? 'connecting') : 'unpaired'}>
      <p className="sw-status">
        <span role="status" aria-live="polite">
          {line.text}
        </span>
        {line.detail && <span className="sw-detail"> · {line.detail}</span>}
      </p>
      {paired ? (
        <>
          <button
            type="button"
            className="sw-button"
            aria-describedby="sw-hint"
            onPointerDown={onPointerDown}
            onClick={onClick}
            onKeyDown={onKeyDown}
            onKeyUp={onKeyUp}
            onContextMenu={(e) => e.preventDefault()}
          >
            <span className="sw-label">Press</span>
            <span key={pulse} className={pulse > 0 ? (missed ? 'sw-pulse is-missed' : 'sw-pulse') : 'sw-pulse is-idle'} aria-hidden="true" />
          </button>
          <VoiceBar send={(text) => remote.current?.goal(text) ?? false} />
        </>
      ) : (
        <div className="sw-help">
          <p>On your computer, open Halfnod, choose “Pair phone” and scan the code with this phone’s camera.</p>
        </div>
      )}
      <p id="sw-hint" className="sw-hint">
        {paired ? 'Tap anywhere on the button. One buzz: sent. Two buzzes: not connected yet.' : 'Halfnod switch'}
      </p>
    </main>
  );
}
