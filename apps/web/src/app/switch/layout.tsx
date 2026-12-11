import type { Metadata, Viewport } from 'next';
import { Atkinson_Hyperlegible_Next } from 'next/font/google';
import type { ReactNode } from 'react';
import './switch.css';

const font = Atkinson_Hyperlegible_Next({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--sw-font',
  display: 'swap',
  fallback: ['system-ui', 'sans-serif'],
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: 'Halfnod switch',
  description: 'Your phone as a big wireless switch for Halfnod on your computer.',
  manifest: '/switch/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Halfnod', statusBarStyle: 'black-translucent' },
  icons: { icon: [{ url: '/switch/icons/192', sizes: '192x192', type: 'image/png' }], apple: '/switch/icons/180' },
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const viewport: Viewport = {
  themeColor: '#0a0a0b',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function SwitchLayout({ children }: { children: ReactNode }) {
  return <div className={`sw-root ${font.variable}`}>{children}</div>;
}
