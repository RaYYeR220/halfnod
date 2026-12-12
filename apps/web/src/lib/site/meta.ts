import type { Metadata } from 'next';
import { NUMBERS } from '../../data/numbers';
import { whole } from './format';

export const SITE_URL = 'https://halfnod.vercel.app';
export const TITLE = 'Halfnod: browse any website with one switch';

const { tasks, methods } = NUMBERS.benchmark;
export const DESCRIPTION =
  'Switch scanning crawls a page row by row, a second a step. Say your goal once and Halfnod starts the scan where you are likely to go. ' +
  `Measured on ${tasks} real tasks: ${whole(methods.rowcol.mean)} → ${whole(methods.spoken.mean)} steps per task.`;

export const OG_IMAGE = {
  url: '/og.png',
  width: 1200,
  height: 630,
  alt: `Now the highlight lands. Halfnod takes ${whole(methods.spoken.mean)} scan steps per web task where row-column scanning takes ${whole(methods.rowcol.mean)}.`,
};

/** A page's own title, description and address, with the shared image. */
export function pageMeta(path: string, page: { title: string; description: string }): Metadata {
  const full = `${page.title} · Halfnod`;
  return {
    title: page.title,
    description: page.description,
    alternates: { canonical: path },
    openGraph: { type: 'website', siteName: 'Halfnod', url: path, title: full, description: page.description, images: [OG_IMAGE] },
    twitter: { card: 'summary_large_image', title: full, description: page.description, images: [OG_IMAGE] },
  };
}
