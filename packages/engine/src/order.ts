import { DEFAULT_VIEWPORT, type El, type Viewport } from './types';

const DEFAULT_TOL_PX = 10;

/**
 * Groups elements into visual rows. After a stable sort by top y, an element joins the
 * current band when its y is within tolPx of the band's first element; rows come out
 * sorted by y and items within a row by x. Ties keep input (DOM) order.
 */
export function rowBands(els: El[], tolPx: number = DEFAULT_TOL_PX): El[][] {
  const byY = [...els].sort((a, b) => a.bbox[1] - b.bbox[1]);
  const rows: El[][] = [];
  let band: El[] = [];
  let bandTop = 0;
  for (const el of byY) {
    if (band.length > 0 && el.bbox[1] - bandTop <= tolPx) {
      band.push(el);
      continue;
    }
    if (band.length > 0) rows.push(band);
    band = [el];
    bandTop = el.bbox[1];
  }
  if (band.length > 0) rows.push(band);
  for (const row of rows) row.sort((a, b) => a.bbox[0] - b.bbox[0]);
  return rows;
}

export function readingOrder(els: El[], tolPx: number = DEFAULT_TOL_PX): El[] {
  return rowBands(els, tolPx).flat();
}

/** Viewport page with scrollTop = 0; elements above the page top count as page 0. */
export function viewportPage(el: El, vp: Viewport = DEFAULT_VIEWPORT): number {
  return Math.max(0, Math.floor(el.bbox[1] / vp.h));
}

/**
 * Elements split by viewport page, each page in reading order. Empty pages between
 * occupied ones are kept so that pages(els)[viewportPage(el)] contains el.
 */
export function pages(els: El[], vp: Viewport = DEFAULT_VIEWPORT): El[][] {
  const buckets: El[][] = [];
  for (const el of els) {
    const p = viewportPage(el, vp);
    while (buckets.length <= p) buckets.push([]);
    buckets[p].push(el);
  }
  return buckets.map((bucket) => readingOrder(bucket));
}
