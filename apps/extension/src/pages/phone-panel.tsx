import { useEffect, useMemo, useState } from 'preact/hooks';
import { pairingUrl } from 'web/rtc';
import { qrPath } from 'web/qr';
import { browser } from 'wxt/browser';
import { normalizePhoneStatus, PHONE_KEY, PHONE_OFF, phoneStatusText, type PhoneStatus } from '../shared/phone';
import type { Settings } from '../shared/settings';
import { loadSettings, toBackground, watchSettings } from '../shared/store';

function QrCode(props: { url: string }) {
  const qr = useMemo(() => qrPath(props.url), [props.url]);
  return (
    <svg class="qr" viewBox={`0 0 ${qr.size} ${qr.size}`} shape-rendering="crispEdges" role="img" aria-label="Pairing code for your phone">
      <rect width={qr.size} height={qr.size} fill="#ffffff" />
      <path d={qr.d} fill="#000000" />
    </svg>
  );
}

/** Pairing and status of the phone switch, for the popup and the options page. */
export function PhonePanel() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<PhoneStatus>(PHONE_OFF);
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmUnpair, setConfirmUnpair] = useState(false);

  useEffect(() => {
    void loadSettings().then(setSettings);
    void browser.storage.session.get(PHONE_KEY).then((got) => setStatus(normalizePhoneStatus(got[PHONE_KEY])));
    const unwatch = watchSettings(setSettings);
    const onChange = (changes: Record<string, { newValue?: unknown }>, area: string) => {
      if (area === 'session' && PHONE_KEY in changes) setStatus(normalizePhoneStatus(changes[PHONE_KEY].newValue));
    };
    browser.storage.onChanged.addListener(onChange);
    return () => {
      unwatch();
      browser.storage.onChanged.removeListener(onChange);
    };
  }, []);

  const room = settings?.phoneRoom ?? null;
  const url = room && settings ? pairingUrl(settings.apiBase, room) : null;
  const codeVisible = url !== null && (showCode || status.state === 'waiting' || status.state === 'off');
  const line = phoneStatusText(status);

  /** Also (re)starts the link: pairing again keeps the same room. */
  const pair = async () => {
    setBusy(true);
    await toBackground({ type: 'phone-pair' });
    setShowCode(true);
    setBusy(false);
  };

  const unpair = async () => {
    if (!confirmUnpair) {
      setConfirmUnpair(true);
      return;
    }
    setBusy(true);
    await toBackground({ type: 'phone-unpair' });
    setConfirmUnpair(false);
    setShowCode(false);
    setBusy(false);
  };

  return (
    <div class="phone">
      <p class="status phone-status">
        <span role="status" aria-live="polite">
          {room ? line.text : 'No phone paired.'}
        </span>
        {room && line.detail ? <span class="phone-detail"> · {line.detail}</span> : null}
      </p>
      {codeVisible && url ? (
        <div class="phone-code">
          <QrCode url={url} />
          <p class="muted">
            Scan it with your phone’s camera, or open this link on the phone: <span class="phone-link">{url}</span>
          </p>
          <p class="muted">The phone becomes one big button. Keep that page open; it reconnects by itself.</p>
        </div>
      ) : null}
      <div class="row">
        {room ? (
          <>
            <button type="button" onClick={() => (codeVisible ? setShowCode(false) : void pair())} disabled={busy} aria-expanded={codeVisible}>
              {codeVisible ? 'Hide pairing code' : 'Show pairing code'}
            </button>
            <button type="button" onClick={unpair} disabled={busy}>
              {confirmUnpair ? 'Press again to unpair' : 'Unpair phone'}
            </button>
          </>
        ) : (
          <button type="button" class="primary" onClick={pair} disabled={busy || settings === null}>
            Pair phone
          </button>
        )}
      </div>
    </div>
  );
}
