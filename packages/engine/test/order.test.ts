import { describe, expect, it } from 'vitest';
import type { El } from '../src/index';
import { DEFAULT_VIEWPORT, pages, readingOrder, rowBands, viewportPage } from '../src/index';

function el(id: string, x: number, y: number, w = 20, h = 10): El {
  return { id, tag: 'button', text: id, bbox: [x, y, w, h], clickable: true };
}

const ids = (list: El[]) => list.map((e) => e.id);

describe('rowBands', () => {
  it('groups elements whose top y is within the tolerance of the band start', () => {
    const rows = rowBands([el('a', 0, 10), el('b', 50, 14), el('c', 0, 40)]);
    expect(rows.map(ids)).toEqual([['a', 'b'], ['c']]);
  });

  it('sorts items within a row by x and rows by y', () => {
    const rows = rowBands([el('c', 0, 40), el('right', 300, 12), el('left', 10, 10)]);
    expect(rows.map(ids)).toEqual([['left', 'right'], ['c']]);
  });

  it('anchors the band on its first element rather than chaining', () => {
    const rows = rowBands([el('a', 0, 0), el('b', 0, 8), el('c', 0, 16)]);
    expect(rows.map(ids)).toEqual([['a', 'b'], ['c']]);
  });

  it('respects a custom tolerance', () => {
    const rows = rowBands([el('a', 0, 10), el('b', 50, 14)], 2);
    expect(rows.map(ids)).toEqual([['a'], ['b']]);
  });

  it('returns no rows for no elements', () => {
    expect(rowBands([])).toEqual([]);
  });
});

describe('readingOrder', () => {
  it('orders a 2x2 grid TL, TR, BL, BR', () => {
    const grid = [el('BR', 200, 100), el('TL', 0, 0), el('BL', 0, 103), el('TR', 200, 4)];
    expect(ids(readingOrder(grid))).toEqual(['TL', 'TR', 'BL', 'BR']);
  });

  it('keeps zero-size boxes', () => {
    const list = [el('a', 0, 0, 0, 0), el('b', 30, 0, 20, 10)];
    expect(ids(readingOrder(list))).toEqual(['a', 'b']);
  });

  it('is stable for identical positions', () => {
    const list = [el('first', 5, 5), el('second', 5, 5), el('third', 5, 5)];
    expect(ids(readingOrder(list))).toEqual(['first', 'second', 'third']);
  });
});

describe('viewportPage', () => {
  it('uses floor(y / h) with the default 1280x1080 viewport', () => {
    expect(DEFAULT_VIEWPORT).toEqual({ w: 1280, h: 1080 });
    expect(viewportPage(el('a', 0, 1079))).toBe(0);
    expect(viewportPage(el('b', 0, 1080))).toBe(1);
    expect(viewportPage(el('c', 0, 3000))).toBe(2);
  });

  it('honours a custom viewport', () => {
    expect(viewportPage(el('a', 0, 600), { w: 800, h: 500 })).toBe(1);
  });

  it('puts elements above the page top on the first page', () => {
    expect(viewportPage(el('a', 0, -40))).toBe(0);
  });
});

describe('pages', () => {
  it('splits reading order by viewport page', () => {
    const list = [el('p1b', 300, 1100), el('p0b', 0, 500), el('p1a', 0, 1100), el('p0a', 0, 0)];
    expect(pages(list).map(ids)).toEqual([
      ['p0a', 'p0b'],
      ['p1a', 'p1b'],
    ]);
  });

  it('keeps empty pages between occupied ones so page index equals viewportPage', () => {
    const list = [el('top', 0, 0), el('far', 0, 2500)];
    expect(pages(list).map(ids)).toEqual([['top'], [], ['far']]);
  });

  it('returns no pages for no elements', () => {
    expect(pages([])).toEqual([]);
  });
});
