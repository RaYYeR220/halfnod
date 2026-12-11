import { INTERACTIVE_ROLES, type El } from '@halfnod/engine';

export interface Harvested {
  els: El[];
  nodes: Map<string, Element>;
  hasPassword: boolean;
  url: string;
  title: string;
}

export interface HarvestOptions {
  /** Walk open shadow roots (default true). */
  includeShadow?: boolean;
  /** Walk same-origin iframes (default false). */
  includeSameOriginFrames?: boolean;
}

/** Tag of the element that hosts the overlay; harvest never looks inside it. */
export const OVERLAY_TAG = 'halfnod-overlay';

const TEXT_MAX = 120;
const PASSWORD = 'input[type=password], input[type=Password], input[type=PASSWORD]';
const POINTER_CHECKS_MAX = 4000;
const SKIP_TAGS = new Set(['script', 'style', 'template', 'noscript', 'head', 'svg', 'math', 'link', 'meta', OVERLAY_TAG]);
const CONTROL_TAGS = new Set(['input', 'select', 'textarea']);
const PHRASING = new Set(['span', 'b', 'i', 'em', 'strong', 'small', 'img', 'svg', 'br', 'abbr', 'mark', 'sup', 'sub', 'u', 'picture']);
const BUTTON_INPUTS = new Set(['submit', 'button', 'reset']);
const LABELABLE = new Set(['input', 'select', 'textarea', 'meter', 'progress', 'output']);

type Kind = 'control' | 'interactive' | null;

function collapse(s: string | null | undefined): string {
  return (s ?? '').replace(/\s+/g, ' ').trim();
}

function clip(s: string, max = TEXT_MAX): string {
  return s.length > max ? s.slice(0, max).trimEnd() : s;
}

function isEditable(el: Element): boolean {
  const ce = el.getAttribute('contenteditable');
  return ce !== null && ce.toLowerCase() !== 'false';
}

function roleOf(el: Element): string {
  return (el.getAttribute('role') ?? '').trim().toLowerCase();
}

function kindOf(el: Element): Kind {
  const tag = el.localName;
  if (tag === 'input') return (el.getAttribute('type') ?? '').toLowerCase() === 'hidden' ? null : 'control';
  if (CONTROL_TAGS.has(tag) || isEditable(el)) return 'control';
  if (tag === 'button' || tag === 'summary') return 'interactive';
  if (tag === 'a' && el.hasAttribute('href')) return 'interactive';
  const roles = roleOf(el).split(/\s+/);
  // A listbox holding options is a container: the options are what gets picked, not the whole list.
  if (roles.includes('listbox') && el.querySelector('[role~=option], button, a[href], input')) return null;
  if (roles.some((r) => INTERACTIVE_ROLES.has(r))) return 'interactive';
  if (el.hasAttribute('onclick')) return 'interactive';
  const tabindex = el.getAttribute('tabindex');
  if (tabindex !== null && tabindex.trim() !== '' && Number(tabindex) >= 0) return 'interactive';
  return null;
}

/** An element whose children are only inline phrasing content (or none). */
function isLeafish(el: Element): boolean {
  for (const child of Array.from(el.children)) {
    if (!PHRASING.has(child.localName)) return false;
  }
  return true;
}

function parentOf(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

function isAriaHidden(el: Element): boolean {
  return el.getAttribute('aria-hidden') === 'true';
}

function rendered(el: Element): boolean {
  return isVisible(el, el.getBoundingClientRect());
}

/**
 * A password field the person could be typing into: one on show, or a hidden step of a login form that
 * is on show. A sign-in form kept in a closed dialog (many sites ship one on every page) does not count.
 */
function livePassword(input: Element): boolean {
  if (rendered(input)) return true;
  const form = (input as HTMLInputElement).form;
  return Boolean(form && rendered(form));
}

/**
 * The suggestion lists of open comboboxes (what aria-controls or aria-owns of an expanded field points
 * at). Some sites mark such a list aria-hidden while it is on screen; it is still what a person picks from.
 */
function openPopups(doc: Document | ShadowRoot): Set<Element> {
  const out = new Set<Element>();
  for (const field of Array.from(doc.querySelectorAll('[aria-expanded="true"][aria-controls], [aria-expanded="true"][aria-owns]'))) {
    const ids = `${field.getAttribute('aria-controls') ?? ''} ${field.getAttribute('aria-owns') ?? ''}`.split(/\s+/).filter(Boolean);
    for (const id of ids) {
      const popup = rootOf(field).getElementById(id);
      if (popup) out.add(popup);
    }
  }
  return out;
}

function isVisible(el: Element, rect: DOMRect): boolean {
  if (!(rect.width > 0 && rect.height > 0)) return false;
  if (typeof el.checkVisibility === 'function') {
    return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  }
  const view = el.ownerDocument.defaultView;
  if (!view) return true;
  const own = view.getComputedStyle(el);
  if (own.visibility === 'hidden' || own.visibility === 'collapse') return false;
  for (let cur: Element | null = el; cur; cur = parentOf(cur)) {
    const style = view.getComputedStyle(cur);
    if (style.display === 'none' || style.opacity === '0') return false;
  }
  return true;
}

function textOf(node: Element): string {
  const inner = (node as HTMLElement).innerText;
  return collapse(typeof inner === 'string' ? inner : node.textContent);
}

/** Text of a label without the controls inside it (a select's options are values, not the label). */
function labelText(label: Element): string {
  const copy = label.cloneNode(true) as Element;
  for (const c of Array.from(copy.querySelectorAll('input, select, textarea'))) c.remove();
  return collapse(copy.textContent);
}

function rootOf(el: Element): Document | ShadowRoot {
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root : el.ownerDocument;
}

function labelledBy(el: Element): string {
  const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
  const root = rootOf(el);
  return collapse(ids.map((id) => collapse(root.getElementById(id)?.textContent)).join(' '));
}

function formLabel(el: Element): string {
  if (!LABELABLE.has(el.localName)) return '';
  const id = el.getAttribute('id');
  if (id) {
    const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
    const label = rootOf(el).querySelector(`label[for="${escaped}"]`);
    if (label) {
      const t = labelText(label);
      if (t) return t;
    }
  }
  const wrapping = el.closest('label');
  return wrapping ? labelText(wrapping) : '';
}

/** Alt text of images inside an element whose own text is empty (icon links and buttons). */
function descendantAlt(el: Element): string {
  const parts: string[] = [];
  for (const node of Array.from(el.querySelectorAll('img[alt], [aria-label], svg title'))) {
    const t = node.localName === 'title' ? node.textContent : (node.getAttribute('alt') ?? node.getAttribute('aria-label'));
    if (collapse(t)) parts.push(collapse(t));
  }
  return parts.join(' ');
}

const TOGGLES = new Set(['checkbox', 'radio']);

/** The label that clicks this control: the one wrapping it, or the one pointing at its id. */
function labelOf(el: Element): Element | null {
  const wrapping = el.closest('label');
  if (wrapping) return wrapping;
  const id = el.getAttribute('id');
  if (!id) return null;
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
  return rootOf(el).querySelector(`label[for="${escaped}"]`);
}

function isTextField(el: Element): boolean {
  const tag = el.localName;
  if (tag === 'textarea' || tag === 'select' || isEditable(el)) return true;
  if (tag !== 'input') return false;
  const type = (el.getAttribute('type') ?? 'text').toLowerCase();
  return !BUTTON_INPUTS.has(type) && type !== 'image';
}

interface Names {
  text: string;
  label?: string;
  placeholder?: string;
}

/**
 * Accessible name, close to the accname order: aria-labelledby, aria-label, <label>, button value,
 * own text (never a field's value), alt, title, placeholder.
 */
function names(el: Element): Names {
  const tag = el.localName;
  const type = (el.getAttribute('type') ?? '').toLowerCase();
  const aria = collapse(el.getAttribute('aria-label'));
  const by = labelledBy(el);
  const form = formLabel(el);
  const alt = collapse(el.getAttribute('alt'));
  const title = collapse(el.getAttribute('title'));
  const placeholder = collapse(el.getAttribute('placeholder') ?? el.getAttribute('aria-placeholder')) || undefined;
  let content = '';
  if (tag === 'input' && BUTTON_INPUTS.has(type)) content = collapse(el.getAttribute('value')) || (type === 'submit' ? 'Submit' : '');
  else if (!isTextField(el)) content = textOf(el) || descendantAlt(el);

  // A title is a tooltip: it names the element only when nothing on show does.
  const label = by || aria || form || alt || (content ? '' : title) || undefined;

  // An unlabelled list is named by its first option ("Next 24 hours", "Choose a country"): page text,
  // never what the person picked.
  const firstOption = tag === 'select' ? collapse((el as HTMLSelectElement).options?.[0]?.text) : '';
  const text = by || aria || form || content || alt || title || placeholder || firstOption || '';
  return { text: clip(text), label: label ? clip(label) : undefined, placeholder: placeholder ? clip(placeholder) : undefined };
}

function cleanHref(el: Element): string | undefined {
  if (el.localName !== 'a' || !el.hasAttribute('href')) return undefined;
  try {
    const url = new URL((el as HTMLAnchorElement).href);
    if (url.protocol === 'http:' || url.protocol === 'https:') return `${url.origin}${url.pathname}`;
    return url.protocol === 'javascript:' ? undefined : url.protocol;
  } catch {
    return undefined;
  }
}

/** Shift from an element's viewport to top-document coordinates; frames carry their own. */
interface Offset {
  dx: number;
  dy: number;
  frame: boolean;
}

/** Collects interactive, visible elements with their accessible names and document-space boxes. */
export function harvest(doc: Document, opts: HarvestOptions = {}): Harvested {
  const includeShadow = opts.includeShadow ?? true;
  const includeFrames = opts.includeSameOriginFrames ?? false;
  const els: El[] = [];
  const nodes = new Map<string, Element>();
  let hasPassword = false;
  let pointerChecks = 0;

  const added = new Set<Element>();

  const add = (el: Element, rect: DOMRect, off: Offset, asRole?: string): void => {
    const view = off.frame ? null : el.ownerDocument.defaultView;
    const x = rect.left + (view?.scrollX ?? 0) + off.dx;
    const y = rect.top + (view?.scrollY ?? 0) + off.dy;
    if (x + rect.width <= 0 || y + rect.height <= 0 || added.has(el)) return;
    added.add(el);
    const { text, label, placeholder } = names(el);
    const tag = el.localName;
    const role = asRole || roleOf(el) || (isEditable(el) ? 'textbox' : '');
    const item: El = {
      id: `e${els.length}`,
      tag,
      text,
      bbox: [Math.round(x), Math.round(y), Math.round(rect.width), Math.round(rect.height)],
      clickable: true,
    };
    if (role) item.role = role;
    if (label) item.label = label;
    if (placeholder) item.placeholder = placeholder;
    if (tag === 'input') item.inputType = (el.getAttribute('type') ?? 'text').toLowerCase() || 'text';
    const name = el.getAttribute('name');
    if (name) item.name = clip(name, 60);
    const href = cleanHref(el);
    if (href) item.href = href;
    els.push(item);
    nodes.set(item.id, el);
  };

  /** The element that sets cursor:pointer (not one inheriting it), with only inline content. */
  const pointerOrigin = (el: Element): boolean => {
    if (pointerChecks >= POINTER_CHECKS_MAX || !isLeafish(el) || !collapse(el.textContent)) return false;
    const view = el.ownerDocument.defaultView;
    if (!view) return false;
    pointerChecks++;
    if (view.getComputedStyle(el).cursor !== 'pointer') return false;
    const parent = parentOf(el);
    return !parent || view.getComputedStyle(parent).cursor !== 'pointer';
  };

  const popups = openPopups(doc);
  const holdsPopup = (el: Element): boolean => {
    for (const p of popups) if (el.contains(p)) return true;
    return false;
  };

  /** `muted`: inside an aria-hidden subtree, where only an open combobox's list is read. */
  const walk = (parent: ParentNode, inside: boolean, off: Offset, muted = false): void => {
    for (const el of Array.from(parent.children)) {
      const tag = el.localName;
      if (tag === 'input' && (el.getAttribute('type') ?? '').toLowerCase() === 'password' && livePassword(el)) hasPassword = true;
      if (SKIP_TAGS.has(tag) || el.hasAttribute('inert')) continue;
      const hidden = popups.has(el) ? false : muted || isAriaHidden(el);
      if (hidden) {
        if (popups.size > 0 && holdsPopup(el)) walk(el, inside, off, true);
        continue;
      }

      let kind = kindOf(el);
      if (!kind && !inside && pointerOrigin(el)) kind = 'interactive';
      if (kind && (!inside || kind === 'control')) {
        const rect = el.getBoundingClientRect();
        if (isVisible(el, rect)) add(el, rect, off);
        else if (TOGGLES.has((el.getAttribute('type') ?? '').toLowerCase()) && tag === 'input') {
          // A styled checkbox or radio: the box itself is invisible, its label is what a person clicks.
          const label = labelOf(el);
          const lr = label?.getBoundingClientRect();
          if (label && lr && isVisible(label, lr)) add(label, lr, off, (el.getAttribute('type') ?? '').toLowerCase());
        }
      }
      const nowInside = inside || kind !== null;

      if (tag === 'iframe') {
        if (includeFrames) walkFrame(el as HTMLIFrameElement, off);
        continue;
      }
      if (includeShadow && el.shadowRoot) walk(el.shadowRoot, nowInside, off);
      walk(el, nowInside, off);
    }
  };

  const walkFrame = (frame: HTMLIFrameElement, off: Offset): void => {
    let inner: Document | null = null;
    try {
      inner = frame.contentDocument;
    } catch {
      inner = null;
    }
    if (!inner?.body) return;
    if (Array.from(inner.querySelectorAll(PASSWORD)).some(livePassword)) hasPassword = true;
    const r = frame.getBoundingClientRect();
    const view = frame.ownerDocument.defaultView;
    const scroll = off.frame ? { x: 0, y: 0 } : { x: view?.scrollX ?? 0, y: view?.scrollY ?? 0 };
    walk(inner.body, false, {
      dx: off.dx + r.left + scroll.x + frame.clientLeft,
      dy: off.dy + r.top + scroll.y + frame.clientTop,
      frame: true,
    });
  };

  if (doc.body) walk(doc.body, false, { dx: 0, dy: 0, frame: false });
  if (Array.from(doc.querySelectorAll(PASSWORD)).some(livePassword)) hasPassword = true;
  return { els, nodes, hasPassword, url: doc.location?.href ?? '', title: collapse(doc.title) };
}

/** What identifies an element across re-renders: everything but its id and box. */
export function signature(el: El): string {
  return [el.tag, el.role ?? '', el.inputType ?? '', el.name ?? '', el.text, el.label ?? '', el.placeholder ?? '', el.href ?? ''].join('|');
}
