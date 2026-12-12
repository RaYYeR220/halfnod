import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { DESCRIPTION, OG_IMAGE, SITE_URL, TITLE } from '../lib/site/meta';
import './theme.css';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: TITLE, template: '%s · Halfnod' },
  description: DESCRIPTION,
  applicationName: 'Halfnod',
  openGraph: { type: 'website', siteName: 'Halfnod', title: TITLE, description: DESCRIPTION, images: [OG_IMAGE] },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION, images: [OG_IMAGE] },
};

export const viewport: Viewport = { themeColor: '#17261f' };

/** Marks the document before the first paint, so pages can show their no-JavaScript parts only without it. */
const MARK_JS = "document.documentElement.dataset.js=''";

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: MARK_JS }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
