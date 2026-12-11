import { browser } from 'wxt/browser';
import { createHost, type Host, type HostStatus } from 'web/rtc';
import type { BgRequest } from '../../src/shared/messages';
import type { OffscreenRequest } from '../../src/shared/phone';
import { toBackground } from '../../src/shared/store';

/**
 * Owns the phone link (the WebRTC peer and its signaling). It lives in an offscreen document so the link
 * survives page loads and the service worker going to sleep. Only chrome.runtime is available here:
 * settings arrive from the background, and presses, goals and status go back to it.
 */
let host: Host | null = null;
let running = '';

function send(msg: BgRequest): void {
  void toBackground(msg);
}

function reportStatus(s: HostStatus): void {
  // The background adds the link category; it knows what the previous state was.
  send({ type: 'phone-status', status: { ...s, link: s.state === 'connected' ? 'connected' : 'off' } });
}

function start(room: string, base: string): void {
  const key = `${base}\n${room}`;
  if (host && running === key) {
    reportStatus(host.status());
    return;
  }
  void host?.stop('closed');
  running = key;
  host = createHost({
    base,
    room,
    onStatus: reportStatus,
    onPress: (p) => send({ type: 'press', tPress: p.tPress, src: 'phone', lagMs: Math.round(p.lagMs) }),
    // Said on the phone: goes to the tab in front, like a press.
    onGoal: (text) => send({ type: 'goal', text, src: 'voice' }),
  });
}

async function stop(unpair: boolean): Promise<void> {
  const h = host;
  host = null;
  running = '';
  // Unpairing tells the phone the pairing is over, so it stops trying to reconnect.
  if (h) await h.stop(unpair ? 'unpair' : 'closed');
  await new Promise((r) => setTimeout(r, 200));
}

browser.runtime.onMessage.addListener((msg: OffscreenRequest, _sender, sendResponse) => {
  if (!msg || msg.target !== 'offscreen') return false;
  if (msg.type === 'phone-start') {
    start(msg.room, msg.base);
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === 'phone-stop') {
    void stop(msg.unpair).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

void toBackground({ type: 'phone-config' }).then((cfg) => {
  if (cfg && !host) start(cfg.room, cfg.base);
});
