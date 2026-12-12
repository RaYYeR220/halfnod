import { NUMBERS } from '../../../data/numbers';
import { ISSUES, repoFile } from '../../../lib/site/links';
import { pageMeta } from '../../../lib/site/meta';
import { SiteFooter } from '../_shell/footer';
import { SiteNav } from '../_shell/nav';
import { Block, PageHead } from '../_shell/page';

export const metadata = pageMeta('/privacy', {
  title: 'Privacy',
  description: 'Exactly what leaves your browser when Halfnod ranks a page, what never does, and what the phone link and dictation send.',
});

const { maxControls, model } = NUMBERS.benchmark;

export default function PrivacyPage() {
  return (
    <>
      <SiteNav current="/privacy" />
      <main id="main">
        <PageHead title="What leaves your browser.">
          Halfnod reads pages inside your browser. To rank a page with the hosted model it sends a short list of controls, never the page. Here is
          all of it.
        </PageHead>

        <Block id="nothing" title="When nothing is sent">
          <div className="prose">
            <p>
              <b>When a page shows a password field (or a login form), nothing is sent.</b>
            </p>
            <p>Sites you exclude send nothing. Row-column mode sends nothing. With the ranking service turned off in the options, nothing is ever sent.</p>
            <p>Where Halfnod would have asked the model, a ranker inside your browser orders the scan instead.</p>
          </div>
        </Block>

        <Block id="sent" title="What is sent, per ranking">
          <div className="prose">
            <p>Otherwise this is what leaves the browser per ranking:</p>
            <ul>
              <li>the goal, if one is set;</li>
              <li>
                up to {maxControls} visible controls, each as its kind (tag and role), label text of at most 60 characters, placeholder and field name
                if it has any, and its position on the page;
              </li>
              <li>
                the short labels of your last 10 actions at most. A value typed into a field that looks like email, phone, password or address is
                replaced with <code>[private]</code>. A value typed elsewhere, a search for instance, is part of that label.
              </li>
            </ul>
          </div>
        </Block>

        <Block id="not-sent" title="What is never sent">
          <div className="prose">
            <p>Page text, links and URLs, cookies, and the contents of fields on the page.</p>
          </div>
        </Block>

        <Block id="server" title="What the server does with it">
          <div className="prose">
            <p>
              It passes the list to the model ({model}, hosted by Venice) and sends the ranking back. <b>The server keeps nothing from the page.</b>{' '}
              It logs only counts, latency and cost.
            </p>
            <p>To limit abuse it counts requests per short hash of the network address, for ten minutes, and adds up what the model cost that day.</p>
          </div>
        </Block>

        <Block id="phone-link" title="The phone link">
          <div className="prose">
            <p>
              Presses and the goal text go from your phone to your computer over an encrypted WebRTC channel, peer to peer. They do not pass through
              our server.
            </p>
            <p>
              To set the link up, the two devices swap connection details through our pairing mailbox, network addresses included. The mailbox drops
              them after ten minutes. A public STUN server run by Google tells each device its own public address, so Google sees that address.
            </p>
            <p>The phone page remembers its pairing code in the phone&apos;s browser, so it can reconnect.</p>
          </div>
        </Block>

        <Block id="dictation" title="Dictation">
          <div className="prose">
            <p>
              “Say what you want” uses your phone browser&apos;s own speech recognition. <b>Depending on the browser, the audio may be sent to the
              company that makes it</b>, under its terms. Halfnod receives only the text, and sends it to your computer over the phone link.
            </p>
            <p>If you would rather not speak, a helper can type the goal in the extension.</p>
          </div>
        </Block>

        <Block id="log" title="The session log">
          <div className="prose">
            <p>
              For timed tasks the extension keeps a log on your computer: presses, steps, times, the website&apos;s name. <b>It never records what
              you typed or said</b>, only how long it was. It stays there until you export or clear it.
            </p>
          </div>
        </Block>

        <Block id="check" title="Check it, or ask">
          <div className="prose">
            <p>
              The code that builds a request is{' '}
              <a href={repoFile('apps/extension/src/shared/predict.ts')}>predict.ts</a>; the server side is{' '}
              <a href={repoFile('apps/web/src/app/api/rank/route.ts')}>the ranking route</a>. Tests count the requests from a page with a password
              field and expect none.
            </p>
            <p>
              Questions and problems: <a href={ISSUES}>open an issue on GitHub</a>.
            </p>
          </div>
        </Block>
      </main>
      <SiteFooter />
    </>
  );
}
