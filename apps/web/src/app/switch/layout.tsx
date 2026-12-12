import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { clash, figtree } from '../fonts';
import './switch.css';

export const metadata: Metadata = {
  title: 'Phone switch',
  description: 'Your phone as a big wireless switch for Halfnod on your computer.',
  manifest: '/switch/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Halfnod', statusBarStyle: 'black-translucent' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const viewport: Viewport = {
  themeColor: '#17261f',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function SwitchLayout({ children }: { children: ReactNode }) {
  return <div className={`sw-root ${figtree.variable} ${clash.variable}`}>{children}</div>;
}
