import Link from 'next/link';
import { NUMBERS } from '../../../data/numbers';
import { HERO } from '../../../lib/hero/task';
import { secs, usd } from '../../../lib/site/format';

const { benchmark, pilot } = NUMBERS;
const chosen = pilot.models.find((m) => m.id === pilot.chosen)!;
const [x, y, w, h] = HERO.steps[0].target;

/** The first controls of the hero task's first page, by the names a screen reader gives them. */
const LABELS = ['Search', 'Tripadvisor Plus', 'Review', 'Trips', 'Alerts', 'Profile', 'Cart', 'Hotels', 'Things to Do', 'Vacation Rentals', 'Restaurants', 'Travel Stories', 'More'];

export function Private() {
  return (
    <section className="sec" id="privacy" aria-labelledby="pv-h">
      <div className="wrap priv">
        <div className="reveal">
          <h2 id="pv-h">Private by design.</h2>
          <p className="engine">
            To rank a page, Halfnod sends a short list of what&apos;s on it, never the page itself. If the AI is down or out of budget, a ranker
            trained on Mind2Web keeps working inside your browser.
          </p>
          <ul>
            <li>
              <b>A page with a password field is never sent.</b>
            </li>
            <li>
              <b>Up to {benchmark.maxControls} visible controls leave the browser:</b> name, kind and place on the page, with your goal and short
              labels of your last actions. No links, no page text, nothing from inside a field.
            </li>
            <li>
              <b>Nothing from the page is stored on a server.</b>
            </li>
            <li>
              <b>The session log never records what you typed or said.</b>
            </li>
          </ul>
          <Link className="more" href="/privacy">
            Read exactly what is sent{' '}
            <span className="arr" aria-hidden="true">
              →
            </span>
          </Link>
        </div>
        <div className="reveal">
          <div className="payload" role="group" aria-label="Example: everything that leaves the browser for the first page of the task">
            <div className="t">
              Everything that leaves the browser for this page <span>tripadvisor.com, step 1</span>
            </div>
            <div className="row">
              <span className="key">goal</span>
              <span className="s">&quot;{HERO.sayGoal}&quot;</span>
            </div>
            <div className="row">
              <span className="key">controls</span>
              <span>
                <span className="s">{LABELS.map((l) => `"${l}"`).join(' ')}</span> … up to {benchmark.maxControls}, each with its kind and place, such
                as a link, {w} × {h} at {x}, {y}
              </span>
            </div>
            <div className="row">
              <span className="key">last actions</span>
              <span>none yet on step 1</span>
            </div>
            <div className="row">
              <span className="key">not sent</span>
              <span>
                <s>links</s> · <s>page text</s> · <s>cookies</s> · <s>field contents</s> · <s>password pages</s>
              </span>
            </div>
            <p className="foot">
              Ranked by {benchmark.model} via Venice, chosen from {pilot.models.length} models in a {pilot.steps}-step pilot: median ~
              {secs(chosen.medianMs)} s per ranking, about {usd(chosen.usd / pilot.steps)} per page.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
