import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible_Mono, Atkinson_Hyperlegible_Next, Figtree, Geist_Mono } from 'next/font/google';
import localFont from 'next/font/local';
import type { ReactNode } from 'react';
import './play.css';

// Theme a (light): Atkinson Hyperlegible Next + Mono. Theme b (dark): Clash Display, Figtree, Geist Mono.
const atkinson = Atkinson_Hyperlegible_Next({ subsets: ['latin'], weight: ['400', '700'], variable: '--pl-f-atkinson', display: 'swap', adjustFontFallback: false });
const atkinsonMono = Atkinson_Hyperlegible_Mono({ subsets: ['latin'], weight: ['400', '600'], variable: '--pl-f-atkinson-mono', display: 'swap', adjustFontFallback: false });
const figtree = Figtree({ subsets: ['latin'], weight: ['400', '600', '700'], variable: '--pl-f-figtree', display: 'swap', preload: false });
const geistMono = Geist_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--pl-f-geist-mono', display: 'swap', preload: false });
// Clash Display: Indian Type Foundry via Fontshare, ITF Free Font License (free for commercial use and self-hosting).
const clash = localFont({
  src: [
    { path: './fonts/ClashDisplay-500.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ClashDisplay-600.woff2', weight: '600', style: 'normal' },
  ],
  variable: '--pl-f-clash',
  display: 'swap',
  preload: false,
});

export const metadata: Metadata = {
  title: 'Halfnod playground: be the switch',
  description: 'Play a real website task with one switch, on real Mind2Web pages, then see what standard row-column scanning needs for the same task.',
  robots: { index: false, follow: false },
  icons: { icon: [{ url: '/switch/icons/192', sizes: '192x192', type: 'image/png' }] },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
};

export default function PlayLayout({ children }: { children: ReactNode }) {
  return <div className={[atkinson.variable, atkinsonMono.variable, figtree.variable, geistMono.variable, clash.variable].join(' ')}>{children}</div>;
}
