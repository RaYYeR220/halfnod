/**
 * happy-dom has no layout engine: every rect is zero. Fixtures give elements a box with
 * data-box="x,y,w,h" (viewport coordinates); elements without one get a small default box.
 */
export function fakeLayout(defaultBox: [number, number, number, number] = [10, 10, 120, 24]): () => void {
  const original = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function (this: Element): DOMRect {
    const raw = this.getAttribute('data-box');
    const [x, y, w, h] = raw ? raw.split(',').map(Number) : defaultBox;
    return {
      x,
      y,
      width: w,
      height: h,
      left: x,
      top: y,
      right: x + w,
      bottom: y + h,
      toJSON: () => ({}),
    } as DOMRect;
  };
  return () => {
    Element.prototype.getBoundingClientRect = original;
  };
}
