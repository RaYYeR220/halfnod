import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next } from 'next/font/google';
import type { ReactNode } from 'react';
import { clash, figtree, geistMono } from '../fonts';
import './play.css';

// The dark look (theme b, the default) uses the site's own fonts; the light one Atkinson Hyperlegible Next and Mono.
const atkinson = Atkinson_Hyperlegible_Next({ subsets: ['latin'], weight: ['400', '700'], variable: '--pl-f-atkinson', display: 'swap', adjustFontFallback: false, preload: false });
const atkinsonMono = Atkinson_Hyperlegible_Mono({ subsets: ['latin'], weight: ['400', '600'], variable: '--pl-f-atkinson-mono', display: 'swap', adjustFontFallback: false, preload: false });

export const metadata: Metadata = {
  title: 'Playground: be the switch',
  description: 'Play a real website task with one switch, on real Mind2Web pages, then see what standard row-column scanning needs for the same task.',
  alternates: { canonical: '/play' },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function PlayLayout({ children }: { children: ReactNode }) {
  return <div className={[atkinson.variable, atkinsonMono.variable, figtree.variable, geistMono.variable, clash.variable].join(' ')}>{children}</div>;
}
