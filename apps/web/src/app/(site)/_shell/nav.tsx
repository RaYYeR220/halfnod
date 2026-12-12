import Link from 'next/link';
import { RELEASES } from '../../../lib/site/links';
import { Brand } from './mark';

/** Only the light page is fetched ahead: the landing and the playground bring images, fonts and styles of their own. */
const LINKS = [
  { href: '/#how', label: 'How it works', ahead: false },
  { href: '/bench', label: 'Benchmark', ahead: null },
  { href: '/play', label: 'Playground', ahead: false },
] as const;

/** On the landing the nav lies over the field; other pages get a hairline under it. */
export function SiteNav({ over = false, current }: { over?: boolean; current?: string }) {
  return (
    <header className={over ? 'nav' : 'nav nav-page'}>
      <div className="wrap">
        <Brand label="Halfnod, home" />
        <nav className="links" aria-label="Primary">
          {LINKS.map((l) => (
            <Link key={l.href} href={l.href} prefetch={l.ahead} aria-current={l.href === current ? 'page' : undefined}>
              {l.label}
            </Link>
          ))}
        </nav>
        <a className="btn ghost" href={RELEASES}>
          Get the extension
        </a>
      </div>
    </header>
  );
}
