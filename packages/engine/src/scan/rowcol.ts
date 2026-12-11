import { pages, rowBands } from '../order';
import { DEFAULT_VIEWPORT, type Cost, type El, type Viewport } from '../types';

/**
 * Row-column scan per page: rows are highlighted one step each, then the items of the
 * chosen row. Each page ends with a "next page" row.
 * steps = sum over earlier pages of (rows + 1) + row + column (both 1-based).
 */
export function rowColCost(els: El[], targetId: string, vp: Viewport = DEFAULT_VIEWPORT): Cost {
  const pageList = pages(els, vp);
  let steps = 0;
  for (let page = 0; page < pageList.length; page++) {
    const rows = rowBands(pageList[page]);
    for (let r = 0; r < rows.length; r++) {
      const c = rows[r].findIndex((el) => el.id === targetId);
      if (c >= 0) return { steps: steps + r + 1 + c + 1, presses: page + 2 };
    }
    steps += rows.length + 1;
  }
  throw new RangeError(`target ${targetId} is not among the elements`);
}
