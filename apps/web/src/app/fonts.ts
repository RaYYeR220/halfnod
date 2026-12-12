import { Figtree, Geist_Mono } from 'next/font/google';
import localFont from 'next/font/local';

/** Display. Clash Display: Indian Type Foundry via Fontshare, ITF Free Font License (free for commercial use and self-hosting). */
export const clash = localFont({
  src: [
    { path: './fonts/ClashDisplay-500.woff2', weight: '500', style: 'normal' },
    { path: './fonts/ClashDisplay-600.woff2', weight: '600', style: 'normal' },
  ],
  variable: '--f-clash',
  display: 'swap',
});

/** Text. */
export const figtree = Figtree({ subsets: ['latin'], variable: '--f-figtree', display: 'swap' });

/** Numbers and captions under real numbers. */
export const geistMono = Geist_Mono({ subsets: ['latin'], variable: '--f-geist-mono', display: 'swap' });
