import type { Op } from '@halfnod/engine';

export interface Action {
  op: Op;
  el: Element;
  value?: string;
}

function norm(s: string): string {
  return s.replace(/\s+/g, ' ').trim().toLowerCase();
}

function isEditable(el: Element): boolean {
  const ce = el.getAttribute('contenteditable');
  return ce !== null && ce.toLowerCase() !== 'false';
}

/**
 * The `value` setter from the element's prototype chain, skipping any instance-level property a
 * framework installed to track writes (React does this): writing through it makes the next input
 * event look like a real edit.
 */
function nativeValueSetter(el: Element): ((v: string) => void) | null {
  for (let p = Object.getPrototypeOf(el) as object | null; p; p = Object.getPrototypeOf(p) as object | null) {
    const d = Object.getOwnPropertyDescriptor(p, 'value');
    if (d?.set) return d.set as (v: string) => void;
  }
  return null;
}

function eventInit(el: Element): MouseEventInit {
  const r = el.getBoundingClientRect();
  return {
    bubbles: true,
    cancelable: true,
    composed: true,
    view: el.ownerDocument.defaultView ?? undefined,
    clientX: r.left + r.width / 2,
    clientY: r.top + r.height / 2,
    button: 0,
  };
}

function pointer(type: string, init: MouseEventInit): Event {
  const opts = { ...init, pointerId: 1, pointerType: 'mouse', isPrimary: true, buttons: type === 'pointerdown' ? 1 : 0 };
  return typeof PointerEvent === 'function' ? new PointerEvent(type, opts) : new MouseEvent(type, opts);
}

function focus(el: Element): void {
  const f = (el as HTMLElement).focus;
  if (typeof f === 'function') f.call(el, { preventScroll: true });
}

/** Share of the window above the Halfnod panel (overlay.ts keeps the lower 48vh plus a margin for it). */
const ABOVE_PANEL = 0.5;

/**
 * Brings the element into the upper part of the window, above the Halfnod panel, unless it is already
 * there: centring it would put it behind the panel, out of the next scan.
 */
function reveal(el: Element): void {
  if (typeof el.scrollIntoView !== 'function') return;
  const view = el.ownerDocument.defaultView;
  const h = view?.innerHeight ?? 0;
  const r = el.getBoundingClientRect();
  if (r.height > 0 && r.top >= 0 && r.bottom <= h * ABOVE_PANEL) return;
  el.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' });
  if (view && h > 0) view.scrollBy({ top: -Math.round(h * 0.15), behavior: 'instant' });
}

function click(el: Element): void {
  reveal(el);
  const init = eventInit(el);
  el.dispatchEvent(pointer('pointerover', init));
  el.dispatchEvent(new MouseEvent('mouseover', init));
  el.dispatchEvent(pointer('pointerdown', init));
  el.dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1 }));
  focus(el);
  el.dispatchEvent(pointer('pointerup', init));
  el.dispatchEvent(new MouseEvent('mouseup', init));
  const native = (el as HTMLElement).click;
  if (typeof native === 'function') native.call(el);
  else el.dispatchEvent(new MouseEvent('click', init));
}

function fireInput(el: Element, value: string): void {
  const init = { bubbles: true, cancelable: false, composed: true, inputType: 'insertText', data: value };
  el.dispatchEvent(typeof InputEvent === 'function' ? new InputEvent('input', init) : new Event('input', init));
}

function fireChange(el: Element): void {
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function type(el: Element, value: string): void {
  reveal(el);
  focus(el);
  const tag = el.localName;
  if (tag === 'input' || tag === 'textarea') {
    const set = nativeValueSetter(el);
    if (set) set.call(el, value);
    else (el as HTMLInputElement).value = value;
    fireInput(el, value);
    fireChange(el);
    return;
  }
  if (isEditable(el)) {
    const doc = el.ownerDocument;
    const sel = doc.getSelection?.();
    if (sel) {
      const range = doc.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    }
    let inserted = false;
    try {
      inserted = typeof doc.execCommand === 'function' && doc.execCommand('insertText', false, value);
    } catch {
      inserted = false;
    }
    if (!inserted || el.textContent !== value) {
      el.textContent = value;
      fireInput(el, value);
    }
    return;
  }
  if (tag === 'select') {
    select(el as HTMLSelectElement, value);
    return;
  }
  throw new Error(`cannot type into <${tag}>`);
}

function select(el: HTMLSelectElement, value: string): void {
  const want = norm(value);
  const options = Array.from(el.options);
  const option =
    options.find((o) => norm(o.text) === want) ??
    options.find((o) => norm(o.value) === want) ??
    options.find((o) => want.length > 0 && norm(o.text).startsWith(want)) ??
    options.find((o) => want.length > 0 && norm(o.text).includes(want));
  if (!option) throw new Error(`no option matches "${value}"`);
  focus(el);
  const set = nativeValueSetter(el);
  if (set) set.call(el, option.value);
  else el.value = option.value;
  if (el.value !== option.value) option.selected = true;
  fireInput(el, option.value);
  fireChange(el);
}

/** Clicks, types or selects the way a person would, with events frameworks listen to. */
export async function perform(a: Action): Promise<void> {
  if (!a.el.isConnected) throw new Error('element is detached');
  switch (a.op) {
    case 'CLICK':
      click(a.el);
      return;
    case 'TYPE':
      type(a.el, a.value ?? '');
      return;
    case 'SELECT':
      if (a.el.localName === 'select') select(a.el as HTMLSelectElement, a.value ?? '');
      else type(a.el, a.value ?? '');
      return;
  }
}

/** Current value of a field (for undo), or null for elements that hold none. */
export function readValue(el: Element): string | null {
  const tag = el.localName;
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return (el as HTMLInputElement).value;
  if (isEditable(el)) return el.textContent ?? '';
  return null;
}
