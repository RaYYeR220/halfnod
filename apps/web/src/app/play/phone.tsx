'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { qrPath } from '../../lib/qr';
import { createHost, pairingUrl, randomId, type HostPress, type HostStatus } from '../../lib/rtc';
import { hostStatusText } from '../switch/latency/samples';

interface PhoneProps {
  onPress(p: HostPress): void;
  onClose(): void;
  onStatus?(s: HostStatus): void;
}

/**
 * Pairs the judge's phone as the switch: a fresh room every time this opens, a QR code to /switch, and
 * presses that carry the phone's own press time (moved onto this page's clock by the link's clock sync).
 */
export function PhonePairing({ onPress, onClose, onStatus }: PhoneProps) {
  const [link, setLink] = useState<string | null>(null);
  const [status, setStatus] = useState<HostStatus | null>(null);
  const pressRef = useRef(onPress);
  const statusRef = useRef(onStatus);

  useEffect(() => {
    pressRef.current = onPress;
    statusRef.current = onStatus;
  });

  useEffect(() => {
    let live = true;
    const room = randomId();
    setLink(pairingUrl(location.origin, room));
    const host = createHost({
      base: location.origin,
      room,
      onStatus: (s) => {
        // A host that was stopped may still report: only the current pairing speaks.
        if (!live) return;
        setStatus(s);
        statusRef.current?.(s);
      },
      onPress: (p) => {
        if (live) pressRef.current(p);
      },
    });
    setStatus(host.status());
    return () => {
      live = false;
      void host.stop('unpair');
    };
  }, []);

  const qr = useMemo(() => (link ? qrPath(link) : null), [link]);

  return (
    <section className="pl-phone" aria-labelledby="pl-phone-h">
      <div className="pl-phone-qr">
        {qr ? (
          <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label="Pairing code: open it with your phone's camera">
            <rect width={qr.size} height={qr.size} fill="#ffffff" />
            <path d={qr.d} fill="#000000" />
          </svg>
        ) : null}
      </div>
      <div className="pl-phone-text">
        <h2 id="pl-phone-h">Your phone is the switch</h2>
        <p>Point your phone&apos;s camera at the code and open the link. The whole phone screen becomes one big button; each press is timed on the phone, so a slow network does not pick the wrong item.</p>
        <p className="pl-phone-status" role="status" aria-live="polite">
          {hostStatusText(status)}
        </p>
        {link ? (
          <p className="pl-phone-link">
            Or send yourself this link and open it on the phone: <code>{link}</code>
          </p>
        ) : null}
        <button type="button" className="pl-btn ghost" onClick={onClose}>
          Stop using the phone
        </button>
      </div>
    </section>
  );
}
