import raw from './site-numbers.json';
import type { SiteNumbers } from '../lib/site/numbers';

/** Every number on the site. Written by scripts/site-data.ts (`pnpm run docs`), checked by `pnpm run docs:check`. */
export const NUMBERS = raw as SiteNumbers;
