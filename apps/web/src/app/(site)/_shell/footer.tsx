import Link from 'next/link';
import { NUMBERS } from '../../../data/numbers';
import { RELEASES, REPO } from '../../../lib/site/links';
import { Brand } from './mark';

export function SiteFooter() {
  return (
    <footer>
      <div className="wrap">
        <div className="foot-grid">
          <div>
            <Brand label="Halfnod, home" />
            <p className="foot-line">Browse any website with one switch. Speak for intent, press for control.</p>
          </div>
          <nav aria-label="Footer">
            <h2>Halfnod</h2>
            <ul>
              <li>
                <a href={REPO}>Source code</a>
              </li>
              <li>
                <a href={RELEASES}>Chrome extension (zip)</a>
              </li>
              <li>
                <Link href="/play" prefetch={false}>Playground</Link>
              </li>
              <li>
                <Link href="/switch" prefetch={false}>Phone switch</Link>
              </li>
              <li>
                <Link href="/bench">Benchmark</Link>
              </li>
              <li>
                <Link href="/field">Field notes</Link>
              </li>
              <li>
                <Link href="/privacy">Privacy</Link>
              </li>
            </ul>
          </nav>
          <div>
            <h2>Data and citation</h2>
            <p>Pages from Multimodal-Mind2Web (OSU NLP Group), OpenRAIL; Deng et al., NeurIPS 2023.</p>
            <p>
              <cite>
                Xiang Deng, Yu Gu, Boyuan Zheng, Shijie Chen, Samuel Stevens, Boshi Wang, Huan Sun, Yu Su. “Mind2Web: Towards a Generalist Agent
                for the Web.” NeurIPS 2023.
              </cite>
            </p>
          </div>
        </div>
        <div className="foot-bottom">
          <span>Open source · works with any switch that types Space or Enter · your old phone works too.</span>
          <span>Benchmark: Mind2Web {NUMBERS.benchmark.split}, 1 step ≈ 1 s.</span>
        </div>
      </div>
    </footer>
  );
}
