import type { ReactNode } from 'react';
import { clash, figtree, geistMono } from '../fonts';
import './site.css';
import './pages.css';

export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <div id="top" className={`site ${clash.variable} ${figtree.variable} ${geistMono.variable}`}>
      <a className="skip" href="#main">
        Skip to content
      </a>
      {children}
    </div>
  );
}
