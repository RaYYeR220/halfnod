import type { El } from '../types';

export interface PagePosition {
  page: number;
  index: number;
}

/** First occurrence of targetId when the pages are scanned in order. */
export function locate(pageList: El[][], targetId: string): PagePosition {
  for (let page = 0; page < pageList.length; page++) {
    const index = pageList[page].findIndex((el) => el.id === targetId);
    if (index >= 0) return { page, index };
  }
  throw new RangeError(`target ${targetId} is not among the elements`);
}
