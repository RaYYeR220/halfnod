import Link from 'next/link';
import { NUMBERS } from '../../../data/numbers';
import { whole } from '../../../lib/site/format';
import { PhonePanel } from './panels';

/** The latest phone latency file, once a real phone has been measured. */
const measured = NUMBERS.phone?.at(-1) ?? null;
const lag = measured?.lagMs.median ?? null;

export function Phone() {
  const ms = lag === null ? null : whole(lag);
  return (
    <section className="sec band" id="phone" aria-labelledby="ph-h">
      <div className="wrap phone-grid">
        <div className="copy reveal">
          <h2 id="ph-h">Your old phone is the switch.</h2>
          <p>
            Scan a QR code and the phone opens Halfnod&apos;s <Link href="/switch" prefetch={false}>switch page</Link>. The whole screen becomes one button. Presses go
            straight to your computer, peer to peer, nothing to install on the phone.
          </p>
          <p>
            Each press carries the phone&apos;s own timestamp, so a press that arrives late still selects what was lit when your finger went down.
          </p>
          <div className="lat">
            <div>
              <span className="k2">Press latency, live</span>
              <div className="v num">
                {ms ?? '—'}
                <small>ms</small>
              </div>
              <p>
                {measured
                  ? `median over ${measured.presses} presses on a real phone${measured.lagMs.p90 === null ? '' : `; 90th percentile ${whole(measured.lagMs.p90)} ms`}.`
                  : 'Not measured yet. We will publish it.'}
              </p>
            </div>
            <div>
              <span className="k2">Clock correction, tested</span>
              <p className="is-text">A real two-browser test sends presses over WebRTC. Turn the clock correction off and that test fails.</p>
            </div>
          </div>
        </div>
        <PhonePanel latencyMs={ms} />
      </div>
    </section>
  );
}
