'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { qrPath } from '../../../lib/qr';
import { createHost, pairingUrl, randomId, type HostStatus } from '../../../lib/rtc';
import { exportDocument, hostStatusText, SAMPLE_TARGET, sampleOf, summarize, type LatencySample } from './samples';

const FLASH_MS = 300;
const GAP_MIN_MS = 1200;
const GAP_SPREAD_MS = 1600;

const ms = (x: number | null): string => (x === null ? '–' : `${Math.round(x)} ms`);

export function LatencyApp() {
  const [room, setRoom] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [status, setStatus] = useState<HostStatus | null>(null);
  const [samples, setSamples] = useState<LatencySample[]>([]);
  const [lit, setLit] = useState(false);
  const collected = useRef<LatencySample[]>([]);
  const flashAt = useRef<number | null>(null);

  useEffect(() => {
    const r = randomId();
    setRoom(r);
    setLink(pairingUrl(location.origin, r));
    const host = createHost({
      base: location.origin,
      room: r,
      onStatus: setStatus,
      onPress: (p) => {
        if (collected.current.length >= SAMPLE_TARGET) return;
        collected.current = [...collected.current, sampleOf(p, collected.current.length + 1, flashAt.current)];
        setSamples(collected.current);
      },
    });
    return () => void host.stop('unpair');
  }, []);

  const collecting = status?.state === 'connected' && samples.length < SAMPLE_TARGET;

  useEffect(() => {
    if (!collecting) {
      setLit(false);
      return;
    }
    let timer: ReturnType<typeof setTimeout>;
    const next = (): void => {
      timer = setTimeout(
        () => {
          setLit(true);
          timer = setTimeout(() => {
            setLit(false);
            next();
          }, FLASH_MS);
        },
        GAP_MIN_MS + Math.random() * GAP_SPREAD_MS,
      );
    };
    next();
    return () => clearTimeout(timer);
  }, [collecting]);

  // The target counts as lit from the first frame that paints it.
  useEffect(() => {
    if (!lit) return;
    const id = requestAnimationFrame((ts) => {
      flashAt.current = performance.timeOrigin + ts;
    });
    return () => cancelAnimationFrame(id);
  }, [lit]);

  const qr = useMemo(() => (link ? qrPath(link) : null), [link]);
  const summary = summarize(samples);

  const download = (): void => {
    const doc = exportDocument(samples, new Date(), navigator.userAgent);
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `halfnod-phone-latency-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };

  const reset = (): void => {
    collected.current = [];
    setSamples([]);
  };

  return (
    <main className="lat">
      <h1>Phone switch latency</h1>
      <p className="lat-muted">
        Measures how late phone presses reach this computer, after the clock correction that Halfnod uses to pick the item that was lit when
        you pressed. Pair a phone, then press it each time the box lights up, {SAMPLE_TARGET} times.
      </p>

      <div className="lat-grid">
        <section className="lat-card" aria-labelledby="lat-pair">
          <h2 id="lat-pair">1. Pair a phone</h2>
          {qr && link ? (
            <svg className="lat-qr" viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" role="img" aria-label="Pairing code for the phone">
              <rect width={qr.size} height={qr.size} fill="#ffffff" />
              <path d={qr.d} fill="#000000" />
            </svg>
          ) : null}
          <p className="lat-link">{link ?? ''}</p>
          <p role="status" aria-live="polite">
            {hostStatusText(status)}
          </p>
          {room ? <p className="lat-muted">This page makes a new pairing every time it opens.</p> : null}
        </section>

        <section className="lat-card" aria-labelledby="lat-measure">
          <h2 id="lat-measure">2. Press when the box lights up</h2>
          <div className={lit ? 'lat-target is-on' : 'lat-target'} aria-hidden="true">
            {lit ? 'Now' : ''}
          </div>
          <p>
            {samples.length} of {SAMPLE_TARGET} presses
            {samples.length >= SAMPLE_TARGET ? ' — done.' : collecting ? '' : ' (waiting for the phone)'}
          </p>
          <dl className="lat-stats">
            <div>
              <dt>Press reaches computer, median</dt>
              <dd>{ms(summary.lagMs.median)}</dd>
            </div>
            <div>
              <dt>…90th percentile</dt>
              <dd>{ms(summary.lagMs.p90)}</dd>
            </div>
            <div>
              <dt>Round trip, median</dt>
              <dd>{ms(summary.rttMs.median)}</dd>
            </div>
            <div>
              <dt>Round trip, 90th percentile</dt>
              <dd>{ms(summary.rttMs.p90)}</dd>
            </div>
            <div>
              <dt>Your reaction, median</dt>
              <dd>{ms(summary.reactionMs.median)}</dd>
            </div>
          </dl>
          <div className="lat-row">
            <button type="button" className="primary" onClick={download} disabled={samples.length === 0}>
              Download JSON
            </button>
            <button type="button" onClick={reset} disabled={samples.length === 0}>
              Start over
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
