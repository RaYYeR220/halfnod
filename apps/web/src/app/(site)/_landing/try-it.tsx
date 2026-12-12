import Link from 'next/link';
import { RELEASES } from '../../../lib/site/links';

export function TryIt() {
  return (
    <section className="sec band" id="try" aria-labelledby="try-h">
      <div className="wrap">
        <div className="head reveal">
          <h2 id="try-h">Try it.</h2>
          <p className="lede">Start in the browser with nothing to install, or add it to Chrome and use it on any website.</p>
        </div>
        <div className="tries">
          <div className="try lead reveal">
            <span className="k2">Playground · zero install</span>
            <h3>Be the switch on a real task</h3>
            <p>
              Replay real Mind2Web tasks on their real pages. Press Space when the highlight lands and watch both counters: yours and row-column
              scanning&apos;s.
            </p>
            <div className="acts">
              <Link className="btn primary" href="/play" prefetch={false}>
                Open the playground{' '}
                <span className="arr" aria-hidden="true">
                  →
                </span>
              </Link>
            </div>
          </div>
          <div className="try reveal">
            <span className="k2">Chrome extension</span>
            <h3>Use it on any website</h3>
            <p>Download the extension as a zip, unzip it, and load it in Chrome today: extensions page, developer mode, Load unpacked.</p>
            <div className="acts">
              <a className="btn ghost" href={RELEASES}>
                Download the zip
              </a>
              <span className="muted">From GitHub Releases</span>
            </div>
          </div>
        </div>
        <div className="works reveal">
          <div>
            <h3>Your switch</h3>
            <p>
              Any adaptive switch interface that sends Space or Enter. Most do; Bluetooth switch interfaces default to it. A keyboard works, and so
              does your phone.
            </p>
          </div>
          <div>
            <h3>Your way of scanning</h3>
            <p>One switch with automatic scanning, or two switches: one to move, one to choose.</p>
          </div>
          <div>
            <h3>Your timing</h3>
            <p>A 60-second timing check sets the scan speed to you, not the other way round.</p>
          </div>
        </div>
      </div>
    </section>
  );
}
