import { pages } from '../order';
import { DEFAULT_VIEWPORT, type Cost, type El, type Viewport } from '../types';
import { locate } from './locate';

/**
 * Page-by-page linear scan in reading order; each page ends with a "next page" item.
 * steps = sum over earlier pages of (items + 1) + 1-based position on the target page.
 */
export function linearCost(els: El[], targetId: string, vp: Viewport = DEFAULT_VIEWPORT): Cost {
  const pageList = pages(els, vp);
  const { page, index } = locate(pageList, targetId);
  let steps = 0;
  for (let u = 0; u < page; u++) steps += pageList[u].length + 1;
  return { steps: steps + index + 1, presses: page + 1 };
}
