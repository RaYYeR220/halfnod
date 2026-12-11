import type { ElementHandle, Locator, Page, Worker } from '@playwright/test';

/**
 * A perfect single-switch user. It knows the gold path, watches the Halfnod panel and presses (through
 * the same tab message a phone press arrives by, stamped with the moment it saw the right item lit) when
 * the highlighted item is the one leading to the next gold action: the group holding the target, the
 * target itself, a value card or chip with the right value, or the right key of the scanning keyboard.
 * It needs the e2e build, whose panel says which elements each item holds.
 */

export type Op = 'CLICK' | 'TYPE' | 'SELECT';

export interface GoldAction {
  /** What a person would call the step. */
  name: string;
  op: Op;
  target(page: Page): Locator;
  /** TYPE: text for the scanning keyboard (keys a–z, 0–9, space . / - @). SELECT: the option's text. */
  value?: string;
  /** TYPE: other spellings a value card or chip may offer that are just as good (case and accents ignored). */
  accept?: string[];
  /** True once the action has taken effect. */
  done(page: Page): Promise<boolean>;
}

/** One gold action as the page side sees it. */
interface Step {
  op: Op;
  text: string;
  accept: string[];
}

/**
 * What the oracle is after: a menu item by id (commands, goal menu), or the next gold action, with the gold
 * actions after it (a card that does several of them in order is just as good).
 */
type Want = { kind: 'item'; id: string } | ({ kind: 'target'; next: Step[] } & Step);

export type Decision =
  | { kind: 'press'; t: number; id: string; label: string; itemKind: string; flow: string; final: boolean; covers: number }
  | { kind: 'paused'; t: number }
  | { kind: 'stale' }
  | { kind: 'unread' }
  | { kind: 'timeout'; why: string };

/**
 * Runs in the page: resolves when the wanted item has been lit for two frames in a row, with the time of
 * the first of them (so the press lands inside the highlight), or when something else needs deciding.
 */
function decide(args: { want: Want; timeoutMs: number; unreadMs: number; els: (Element | null)[] }): Promise<Decision> {
  const { want, timeoutMs, unreadMs, els } = args;
  const el = els[0] ?? null;
  const norm = (s: string | null | undefined): string =>
    (s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  const acceptsFor = (st: Step, v: string | null | undefined): boolean => [st.text, ...st.accept].some((a) => norm(a) === norm(v));
  const accepts = (v: string | null | undefined): boolean => want.kind === 'target' && acceptsFor(want, v);
  const epoch = (t: number): number => performance.timeOrigin + t;
  const host = (): Element | null => document.querySelector('halfnod-overlay');
  const keyOf = (n: HTMLElement): string => `${n.dataset.i}|${n.dataset.id ?? ''}|${n.dataset.label ?? ''}`;
  const leafIds = (n: HTMLElement): string[] => (n.dataset.leafIds ?? '').split(' ').filter(Boolean);
  const leafLabels = (n: HTMLElement): string[] => {
    try {
      return JSON.parse(n.dataset.leafLabels ?? '[]') as string[];
    } catch {
      return [];
    }
  };
  const probe = (node: Element): string => {
    node.dispatchEvent(new CustomEvent('halfnod-probe', { bubbles: true, composed: true }));
    return host()?.getAttribute('data-probe') ?? '';
  };

  let why = 'starting';
  let unreadSince = -1;

  /**
   * How many gold actions, from this one on, a card does exactly (same elements, same operations, right
   * values), or 0. A single-action card counts only for TYPE and SELECT: clicks have no value to get right.
   */
  const cardCovers = (n: HTMLElement, id: string): number => {
    if (want.kind !== 'target' || (n.dataset.kind !== 'value' && n.dataset.kind !== 'deck')) return 0;
    let steps: { idx: number; op: Op; value?: string }[];
    try {
      steps = JSON.parse(n.dataset.steps ?? '[]');
    } catch {
      return 0;
    }
    const gold: Step[] = [want, ...want.next];
    if (steps.length === 0 || steps.length > gold.length) return 0;
    if (steps.length === 1 && want.op === 'CLICK') return 0;
    for (let j = 0; j < steps.length; j++) {
      const g = gold[j];
      const node = els[j];
      if (!node || !node.isConnected) return 0;
      const sid = j === 0 ? id : probe(node);
      if (`e${steps[j].idx}` !== sid || steps[j].op !== g.op) return 0;
      if (g.op !== 'CLICK' && !acceptsFor(g, steps[j].value)) return 0;
    }
    return steps.length;
  };

  /** The item to press now (lit or not), with whether pressing it completes the gold action. */
  const wanted = (panel: Element): { node: HTMLElement; final: boolean; covers?: number } | 'stale' | 'unread' | null => {
    const items = Array.from(panel.querySelectorAll<HTMLElement>('[data-i]'));
    const byId = (id: string) => items.find((n) => n.dataset.id === id) ?? null;
    const flow = (panel as HTMLElement).dataset.flow ?? '';
    if (want.kind === 'item') {
      const node = byId(want.id);
      why = node ? 'waiting for the item' : `no item ${want.id} in flow ${flow}`;
      return node ? { node, final: true } : null;
    }
    if (flow === 'main') {
      if (!el) {
        why = 'no target on the page';
        return null;
      }
      if (!el.isConnected) return 'stale';
      const id = probe(el);
      if (!id) {
        why = 'target not read by Halfnod';
        if (unreadSince < 0) unreadSince = performance.now();
        return performance.now() - unreadSince > unreadMs ? 'unread' : null;
      }
      unreadSince = -1;
      // The card doing the most gold actions at once wins; then the page item holding the target.
      let best: { node: HTMLElement; covers: number } | null = null;
      for (const n of items) {
        const c = cardCovers(n, id);
        if (c > 0 && (!best || c > best.covers)) best = { node: n, covers: c };
      }
      if (best) return { node: best.node, final: true, covers: best.covers };
      const holder = items.find((n) => !['value', 'deck', 'command'].includes(n.dataset.kind ?? '') && leafIds(n).includes(id));
      if (holder) return { node: holder, final: want.op === 'CLICK' && holder.dataset.kind === 'element' };
      why = 'target not on screen: next page';
      const next = byId('cmd:next-page');
      return next ? { node: next, final: false } : null;
    }
    if (flow === 'chips') {
      if (want.op === 'SELECT') {
        const opt = items.find((n) => leafLabels(n).some((l) => norm(l) === norm(want.text)));
        why = opt ? 'waiting for the option' : 'option not listed';
        return opt ? { node: opt, final: opt.dataset.kind === 'chip' } : null;
      }
      const chip = items.find((n) => n.dataset.kind === 'chip' && accepts(n.dataset.label));
      if (chip) return { node: chip, final: true };
      const kb = byId('chips:keyboard');
      return kb ? { node: kb, final: false } : null;
    }
    if (flow === 'keyboard') {
      const buffer = panel.querySelector('.hn-buffer')?.textContent ?? '';
      const text = want.text.toLowerCase();
      let key: string;
      if (buffer.trim() === text) key = 'Done';
      else if (text.startsWith(buffer)) {
        const start = buffer.lastIndexOf(' ') + 1;
        const word = text.slice(start).split(' ')[0];
        const comp = buffer.length > start ? items.find((n) => n.dataset.kind === 'key' && !n.closest('.hn-kb-row') && n.dataset.label === word) : undefined;
        if (comp && !panel.querySelector('.hn-kb-row.is-open')) return { node: comp, final: false };
        const c = text[buffer.length];
        key = c === ' ' ? 'space' : c;
      } else key = 'Delete';
      if (key === 'Delete') {
        const del = byId('kb:delete');
        return del ? { node: del, final: false } : null;
      }
      const open = panel.querySelector<HTMLElement>('.hn-kb-row.is-open');
      if (open) {
        const cell = Array.from(open.querySelectorAll<HTMLElement>('[data-i]')).find((n) => n.dataset.label === key);
        why = cell ? `waiting for key ${key}` : `key ${key} not in the open row`;
        return cell ? { node: cell, final: key === 'Done' } : null;
      }
      const row = items.find((n) => n.classList.contains('hn-kb-row') && (n.dataset.label ?? '').split(' ').includes(key));
      why = row ? `waiting for the row with ${key}` : `no row with ${key}`;
      return row ? { node: row, final: false } : null;
    }
    why = `unexpected flow ${flow}`;
    return null;
  };

  return new Promise((resolve) => {
    const deadline = performance.now() + timeoutMs;
    let seen: { key: string; t: number } | null = null;
    const frame = (): void => {
      const now = performance.now();
      if (now > deadline) {
        resolve({ kind: 'timeout', why });
        return;
      }
      const panel = host()?.shadowRoot?.querySelector<HTMLElement>('.hn-panel');
      if (!panel || panel.childElementCount === 0) {
        why = 'no panel';
        seen = null;
        requestAnimationFrame(frame);
        return;
      }
      if (panel.classList.contains('is-paused')) {
        resolve({ kind: 'paused', t: epoch(now) });
        return;
      }
      const lit = panel.querySelector<HTMLElement>('.is-lit');
      if (!lit) {
        why = 'busy';
        seen = null;
        requestAnimationFrame(frame);
        return;
      }
      const w = wanted(panel);
      if (w === 'stale' || w === 'unread') {
        resolve({ kind: w });
        return;
      }
      if (w && keyOf(w.node) === keyOf(lit)) {
        if (seen && seen.key === keyOf(lit)) {
          resolve({
            kind: 'press',
            t: epoch(seen.t),
            id: lit.dataset.id ?? '',
            label: lit.dataset.label ?? '',
            itemKind: lit.dataset.kind ?? (lit.classList.contains('hn-kb-row') ? 'row' : ''),
            flow: panel.dataset.flow ?? '',
            final: w.final,
            covers: w.covers ?? 1,
          });
          return;
        }
        seen = { key: keyOf(lit), t: now };
      } else seen = null;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

export interface PressRecord {
  at: number;
  label: string;
  id: string;
  itemKind: string;
  flow: string;
  final: boolean;
  resume?: boolean;
}

/** Drives one tab where Halfnod is on. */
export class Oracle {
  readonly presses: PressRecord[] = [];

  constructor(
    private readonly page: Page,
    private readonly worker: Worker,
    private readonly tabId: number,
  ) {}

  /** A press stamped at epoch time t, delivered as the phone's presses are. */
  async press(t: number): Promise<void> {
    await this.worker.evaluate(({ id, t }) => chrome.tabs.sendMessage(id, { type: 'press', tPress: t, src: 'phone', lagMs: 0 }), { id: this.tabId, t });
  }

  /** Waits until the panel is scanning (or paused) again: after a press, a page load, or a busy spell. */
  async idle(timeoutMs = 30_000): Promise<void> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const ok = await this.page
        .evaluate(() => {
          const panel = document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector('.hn-panel');
          return Boolean(panel && (panel.querySelector('.is-lit') || panel.classList.contains('is-paused')));
        })
        .catch(() => false);
      if (ok) return;
      await this.page.waitForTimeout(150);
    }
    throw new Error('Halfnod did not come back after the page changed');
  }

  private async decideOnce(want: Want, els: (ElementHandle<Element> | null)[], timeoutMs: number): Promise<Decision> {
    let d: Decision;
    try {
      d = await this.page.evaluate(decide, { want, timeoutMs, unreadMs: 6000, els });
    } catch (e) {
      // The page navigated while we watched.
      d = { kind: 'timeout', why: `page changed (${String(e).slice(0, 80)})` };
    }
    if (process.env.HN_DEBUG) console.log(new Date().toISOString().slice(11, 19), JSON.stringify(want).slice(0, 80), els[0] ? 'el' : 'no-el', JSON.stringify(d));
    return d;
  }

  /** Presses for a decision; returns how many gold actions the press completes (0 if it only moves on). */
  private async act(d: Decision): Promise<number> {
    if (d.kind === 'paused') {
      await this.press(d.t);
      this.presses.push({ at: Date.now(), label: '(resume)', id: '', itemKind: '', flow: '', final: false, resume: true });
      await this.page.waitForTimeout(120);
      return 0;
    }
    if (d.kind !== 'press') return 0;
    await this.press(d.t);
    this.presses.push({ at: Date.now(), label: d.label, id: d.id, itemKind: d.itemKind, flow: d.flow, final: d.final });
    await this.page.waitForTimeout(120);
    if (process.env.HN_DEBUG_SHOTS) {
      const n = String(this.presses.length).padStart(3, '0');
      await this.page.waitForTimeout(1500);
      await this.page.screenshot({ path: `${process.env.HN_DEBUG_SHOTS}/press-${n}.png` }).catch(() => undefined);
      console.log('  after press', n, this.page.url());
    }
    return d.final ? d.covers : 0;
  }

  /** Selects a menu item by id (a command, a goal-menu entry), then waits for `until`. */
  async choose(id: string, until: () => Promise<boolean>, timeoutMs = 120_000): Promise<void> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      if (await until().catch(() => false)) return;
      await this.idle();
      if (await until().catch(() => false)) return;
      const d = await this.decideOnce({ kind: 'item', id }, [], 30_000);
      await this.act(d);
    }
    throw new Error(`could not choose ${id}`);
  }

  private async handles(actions: GoldAction[]): Promise<(ElementHandle<Element> | null)[]> {
    const out: (ElementHandle<Element> | null)[] = [];
    for (const [i, a] of actions.entries()) {
      // The match on show if there is one (sites often keep hidden copies of a link in menus).
      const loc = a.target(this.page);
      const shown = await loc
        .filter({ visible: true })
        .first()
        .elementHandle({ timeout: i === 0 ? 1500 : 150 })
        .catch(() => null);
      out.push(shown ?? (await loc.first().elementHandle({ timeout: i === 0 ? 1500 : 50 }).catch(() => null)));
    }
    return out;
  }

  /**
   * Follows gold action `rest[0]` to its end (a card may also do the ones after it); returns how many
   * gold actions were done and notes on anything unusual.
   */
  async perform(rest: GoldAction[], timeoutMs: number): Promise<{ done: number; notes: string[] }> {
    const a = rest[0];
    const notes: string[] = [];
    const end = Date.now() + timeoutMs;
    const step = (g: GoldAction) => ({ op: g.op, text: g.value ?? '', accept: g.accept ?? [] });
    const want: Want = { kind: 'target', ...step(a), next: rest.slice(1, 4).map(step) };
    let unread = 0;
    while (Date.now() < end) {
      if (await a.done(this.page).catch(() => false)) return { done: 1, notes };
      await this.idle();
      if (await a.done(this.page).catch(() => false)) return { done: 1, notes };
      const els = await this.handles(rest.slice(0, 4));
      const d = await this.decideOnce(want, els, 45_000);
      for (const el of els) await el?.dispose().catch(() => undefined);
      if (d.kind === 'timeout') {
        notes.push(`waited: ${d.why}`);
        continue;
      }
      if (d.kind === 'unread') {
        unread++;
        if (unread === 1) notes.push('target was not among the elements Halfnod read');
        if (unread > 3) throw new Error(`${a.name}: Halfnod never read the target`);
        await this.page.waitForTimeout(1500);
        continue;
      }
      if (d.kind === 'stale') continue;
      const covers = await this.act(d);
      if (covers > 0) {
        // Give the action(s) time to land (a navigation can take a while) before deciding again.
        const last = rest[covers - 1];
        const landBy = Date.now() + 15_000;
        while (Date.now() < landBy && !(await last.done(this.page).catch(() => false))) await this.page.waitForTimeout(250);
        if (covers > 1 && (await last.done(this.page).catch(() => false))) {
          notes.push(`one card did ${covers} actions`);
          return { done: covers, notes };
        }
      }
    }
    throw new Error(`${a.name}: not done in ${Math.round(timeoutMs / 1000)} s`);
  }
}
