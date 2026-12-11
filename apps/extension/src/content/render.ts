import type { Mode, ScanItem } from '@halfnod/engine';
import type { AiState } from '../shared/messages';
import type { MenuUi } from '../shared/settings';

export type FlowKind = 'main' | 'chips' | 'keyboard' | 'goal' | 'listen';

export interface PanelView {
  flow: FlowKind;
  mode: Mode;
  ui: MenuUi;
  switches: 1 | 2;
  /** Breadcrumb for the current level ("Something else", "Type into Search"); empty at the top. */
  title: string;
  /** Items of the level being scanned. */
  items: ScanItem[];
  /** Highlighted index in items, -1 for none. */
  lit: number;
  paused: boolean;
  busy: string | null;
  notice: string | null;
  goal: string | null;
  ai: AiState;
  taskRunning: boolean;
  /** Keyboard flow: the text typed so far and the keyboard's top level (rows stay visible inside a row). */
  buffer?: string;
  keyboardTop?: ScanItem[];
  /** Keyboard flow: id of the row being scanned, if any. */
  openRow?: string;
  pressKeyName: string;
}

export interface Mark {
  x: number;
  y: number;
  w: number;
  h: number;
  tag: string;
  lit: boolean;
  target?: boolean;
}

const AI_TEXT: Record<AiState, string> = {
  on: 'AI on',
  thinking: 'AI thinking…',
  paused: 'AI paused — local predictions',
  private: 'AI off on this page (password field) — local predictions',
  excluded: 'AI off for this site — local predictions',
  off: 'AI off — local predictions',
};

const MODE_TEXT: Record<Mode, string> = { halfnod: 'Halfnod', rowcol: 'Row-column' };

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** The e2e build describes what each item holds, so tests can press the item that leads to an element. */
const DESCRIBE = import.meta.env.MODE === 'e2e';

function leavesOf(item: ScanItem, out: ScanItem[] = []): ScanItem[] {
  if (item.children && item.children.length > 0) for (const c of item.children) leavesOf(c, out);
  else out.push(item);
  return out;
}

function describe(node: HTMLElement, item: ScanItem): void {
  const leaves = leavesOf(item);
  node.dataset.leafIds = leaves.map((l) => l.elId ?? '').join(' ');
  node.dataset.leafLabels = JSON.stringify(leaves.map((l) => l.label));
  const steps = (item.payload as { steps?: unknown } | undefined)?.steps;
  if (Array.isArray(steps)) node.dataset.steps = JSON.stringify(steps);
}

function itemNode(doc: Document, item: ScanItem, i: number, cls: string): HTMLElement {
  const node = el(doc, 'div', `hn-item ${cls}`);
  node.dataset.i = String(i);
  node.dataset.id = item.id;
  node.dataset.kind = item.kind;
  node.dataset.label = item.label;
  if (DESCRIBE) describe(node, item);
  if (item.kind === 'deck') node.append(el(doc, 'span', 'hn-num', `Card ${i + 1}`));
  if (item.kind === 'value') node.append(el(doc, 'span', 'hn-num', 'Suggested'));
  const label = el(doc, 'span', 'hn-label', item.label);
  if (item.children && item.children.length > 0) label.classList.add('hn-opens');
  node.append(label, el(doc, 'span', 'hn-now', 'Now'));
  return node;
}

/** Cards first (the deck, or confident value cards), then the page or the choices, then the commands. */
function itemsBlock(doc: Document, items: ScanItem[]): HTMLElement[] {
  const indexed = items.map((it, i) => [it, i] as const);
  const deck = indexed.filter(([it]) => it.kind === 'deck');
  const values = indexed.filter(([it]) => it.kind === 'value');
  const rest = indexed.filter(([it]) => it.kind !== 'deck' && it.kind !== 'value' && it.kind !== 'command');
  const commands = indexed.filter(([it]) => it.kind === 'command');
  const blocks: HTMLElement[] = [];
  if (deck.length > 0) {
    const box = el(doc, 'div', 'hn-deck');
    for (const [it, i] of deck) box.append(itemNode(doc, it, i, 'hn-card'));
    blocks.push(box);
  }
  if (values.length > 0) {
    const box = el(doc, 'div', 'hn-values');
    box.dataset.n = String(values.length);
    for (const [it, i] of values) box.append(itemNode(doc, it, i, 'hn-card hn-value'));
    blocks.push(box);
  }
  if (rest.length > 0) {
    const box = el(doc, 'div', 'hn-list');
    for (const [it, i] of rest) box.append(itemNode(doc, it, i, it.kind === 'chip' ? 'hn-chip' : 'hn-pill'));
    blocks.push(box);
  }
  if (commands.length > 0) {
    const box = el(doc, 'div', rest.length > 0 || deck.length > 0 || values.length > 0 ? 'hn-list hn-commands' : 'hn-list');
    for (const [it, i] of commands) box.append(itemNode(doc, it, i, 'hn-pill'));
    blocks.push(box);
  }
  return blocks;
}

/** The whole keyboard stays on screen; data-i marks whatever is being scanned right now. */
function keyboardBlock(doc: Document, v: PanelView): HTMLElement[] {
  const top = v.keyboardTop ?? v.items;
  const scanning = new Map(v.items.map((it, i) => [it.id, i]));
  const comps = el(doc, 'div', 'hn-list');
  const kb = el(doc, 'div', 'hn-kb');
  const tail = el(doc, 'div', 'hn-list');
  for (const item of top) {
    const at = scanning.get(item.id);
    if (item.kind === 'group' && item.children) {
      const row = el(doc, 'div', 'hn-kb-row');
      row.dataset.id = item.id;
      row.dataset.label = item.label;
      if (at !== undefined) row.dataset.i = String(at);
      if (v.openRow === item.id) row.classList.add('is-open');
      else if (v.openRow) row.classList.add('is-dim');
      item.children.forEach((key) => {
        const cell = itemNode(doc, key, -1, 'hn-key');
        const k = scanning.get(key.id);
        if (k !== undefined && v.openRow === item.id) cell.dataset.i = String(k);
        else delete cell.dataset.i;
        row.append(cell);
      });
      row.append(el(doc, 'span', 'hn-row-now', 'Now'));
      kb.append(row);
      continue;
    }
    const node = itemNode(doc, item, at ?? -1, item.kind === 'key' ? 'hn-chip' : 'hn-pill');
    if (at === undefined) delete node.dataset.i;
    (item.kind === 'key' ? comps : tail).append(node);
  }
  // Delete and Cancel take the free slot under the second column of rows.
  if (tail.childElementCount > 0) kb.append(tail);
  return [comps, kb].filter((b) => b.childElementCount > 0);
}

function structureKey(v: PanelView): string {
  return [
    v.flow,
    v.mode,
    v.ui,
    v.switches,
    v.title,
    v.busy ?? '',
    v.notice ?? '',
    v.goal ?? '',
    v.ai,
    v.taskRunning,
    v.buffer ?? '',
    v.openRow ?? '',
    v.paused,
    v.items.map((it) => `${it.id}=${it.label}`).join('\u0001'),
  ].join('\u0002');
}

const built = new WeakMap<HTMLElement, string>();

/** Rebuilds the panel when its content changes; otherwise only moves the highlight. */
export function renderPanel(panel: HTMLElement, v: PanelView): void {
  const doc = panel.ownerDocument;
  const key = structureKey(v);
  if (built.get(panel) !== key) {
    built.set(panel, key);
    panel.replaceChildren();
    panel.dataset.flow = v.flow;

    const status = el(doc, 'header', 'hn-status');
    status.append(
      el(doc, 'span', 'hn-brand', 'Halfnod'),
      el(doc, 'span', 'hn-mode', `${MODE_TEXT[v.mode]} · ${v.switches === 2 ? '2 switches' : '1 switch'}`),
      el(doc, 'span', v.goal ? 'hn-goal has-goal' : 'hn-goal', v.goal ? `Goal: ${v.goal}` : 'Goal: none'),
    );
    if (v.taskRunning) status.append(el(doc, 'span', 'hn-task', 'Task running'));
    if (v.mode !== 'rowcol') {
      const ai = el(doc, 'span', 'hn-ai', AI_TEXT[v.ai]);
      ai.dataset.ai = v.ai;
      status.append(ai);
    }
    panel.append(status);

    if (v.title) panel.append(el(doc, 'div', 'hn-crumb', v.title));
    const note = el(doc, 'div', 'hn-note', v.busy ?? v.notice ?? (v.paused ? `Paused — press ${v.pressKeyName} to resume` : ''));
    note.setAttribute('role', 'status');
    panel.append(note);
    if (v.flow === 'keyboard') {
      panel.append(el(doc, 'div', 'hn-buffer', v.buffer ?? ''));
      panel.append(...keyboardBlock(doc, v));
    } else {
      panel.append(...itemsBlock(doc, v.items));
    }
    const hint =
      v.switches === 2
        ? 'Tab: next · Space: select · hold: back'
        : `${v.pressKeyName}: select · hold ${v.pressKeyName}: back · Alt+Shift+H: off`;
    panel.append(el(doc, 'div', 'hn-hint', hint));
  }
  panel.classList.toggle('is-paused', v.paused);
  const lit = v.busy || v.paused ? -1 : v.lit;
  let litNode: HTMLElement | null = null;
  for (const node of Array.from(panel.querySelectorAll<HTMLElement>('[data-i]'))) {
    const on = Number(node.dataset.i) === lit;
    node.classList.toggle('is-lit', on);
    if (on) {
      node.setAttribute('aria-current', 'true');
      litNode ??= node;
    } else node.removeAttribute('aria-current');
  }
  if (litNode) keepInView(panel, litNode);
}

/** A panel taller than its maximum scrolls: the lit item is always scrolled into sight. */
function keepInView(panel: HTMLElement, node: HTMLElement): void {
  if (panel.scrollHeight <= panel.clientHeight + 1) return;
  const p = panel.getBoundingClientRect();
  const r = node.getBoundingClientRect();
  if (r.top < p.top + 8) panel.scrollTop -= p.top + 8 - r.top;
  else if (r.bottom > p.bottom - 8) panel.scrollTop += r.bottom - (p.bottom - 8);
}

/** Positions the outlines on the page; reuses nodes between frames. */
export function renderMarks(layer: HTMLElement, marks: Mark[], viewportH: number): void {
  const doc = layer.ownerDocument;
  while (layer.childElementCount > marks.length) layer.lastElementChild?.remove();
  while (layer.childElementCount < marks.length) {
    const box = el(doc, 'div', 'hn-mark');
    box.append(el(doc, 'span', 'hn-mark-tag'));
    layer.append(box);
  }
  marks.forEach((m, i) => {
    const box = layer.children[i] as HTMLElement;
    box.className = `hn-mark${m.lit ? ' is-lit' : ''}${m.target ? ' is-target' : ''}${m.y < 32 ? ' is-below-top' : ''}`;
    const pad = m.lit ? 4 : 2;
    box.style.left = `${m.x - pad}px`;
    box.style.top = `${m.y - pad}px`;
    box.style.width = `${m.w + pad * 2}px`;
    box.style.height = `${Math.min(m.h, viewportH * 3) + pad * 2}px`;
    const tag = box.firstElementChild as HTMLElement;
    if (tag.textContent !== m.tag) tag.textContent = m.tag;
  });
}
