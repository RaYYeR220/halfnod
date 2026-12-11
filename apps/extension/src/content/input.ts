export interface InputConfig {
  switches: 1 | 2;
  pressKeys: string[];
  nextKeys: string[];
  longPressMs: number;
}

export interface InputGate {
  /** Halfnod is on in this tab: only then are switch keys taken from the page. */
  active(): boolean;
  /** The key should reach the page anyway (paused by the user while typing into a field). */
  passThrough(target: EventTarget | null): boolean;
}

export interface InputHandlers {
  /** A switch press; t is the keydown time on the performance.now() clock. */
  press(t: number): void;
  /** Two-switch mode: move the highlight. */
  next(t: number): void;
  /** Long press: up one level or undo. */
  back(): void;
  /** Alt+Shift+H. */
  toggle(): void;
}

function isToggle(e: KeyboardEvent): boolean {
  return e.code === 'KeyH' && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey;
}

function swallow(e: KeyboardEvent): void {
  e.preventDefault();
  e.stopImmediatePropagation();
}

/**
 * Keyboard switch handling. Listens in the capture phase on the window so the page never sees a switch
 * key while Halfnod is on; does nothing with keys while it is off.
 */
export function attachInput(win: Window, cfg: () => InputConfig, gate: InputGate, h: InputHandlers): () => void {
  let held: { code: string; t: number; long: boolean; timer: ReturnType<typeof setTimeout> } | null = null;

  const role = (e: KeyboardEvent): 'press' | 'next' | null => {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    const c = cfg();
    if (c.pressKeys.includes(e.code)) return 'press';
    if (c.switches === 2 && c.nextKeys.includes(e.code)) return 'next';
    return null;
  };

  const release = (): void => {
    if (held) clearTimeout(held.timer);
    held = null;
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isToggle(e)) {
      swallow(e);
      if (!e.repeat) h.toggle();
      return;
    }
    if (!gate.active()) return;
    const r = role(e);
    if (!r || gate.passThrough(e.target)) return;
    swallow(e);
    if (e.repeat) return;
    if (r === 'next') {
      h.next(e.timeStamp);
      return;
    }
    if (held) return;
    const t = e.timeStamp;
    held = {
      code: e.code,
      t,
      long: false,
      timer: setTimeout(() => {
        if (!held) return;
        held.long = true;
        h.back();
      }, cfg().longPressMs),
    };
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    if (!gate.active()) {
      release();
      return;
    }
    if (held && e.code === held.code) {
      swallow(e);
      const { long, t } = held;
      release();
      if (!long) h.press(t);
      return;
    }
    if (role(e) && !gate.passThrough(e.target)) swallow(e);
  };

  const onKeyPress = (e: KeyboardEvent): void => {
    if (gate.active() && role(e) && !gate.passThrough(e.target)) swallow(e);
  };

  win.addEventListener('keydown', onKeyDown, true);
  win.addEventListener('keyup', onKeyUp, true);
  win.addEventListener('keypress', onKeyPress, true);
  win.addEventListener('blur', release);
  return () => {
    release();
    win.removeEventListener('keydown', onKeyDown, true);
    win.removeEventListener('keyup', onKeyUp, true);
    win.removeEventListener('keypress', onKeyPress, true);
    win.removeEventListener('blur', release);
  };
}

/** Text fields and other places where Space and Enter mean typing. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || !(target instanceof Element)) return false;
  let el: Element | null = target;
  // A focused shadow host reports itself; look at what is focused inside it.
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  if (!el) return false;
  const tag = el.localName;
  if (tag === 'textarea' || tag === 'select') return true;
  if (tag === 'input') {
    const type = (el.getAttribute('type') ?? 'text').toLowerCase();
    return !['button', 'submit', 'reset', 'checkbox', 'radio', 'image', 'file', 'range', 'color'].includes(type);
  }
  return (el as HTMLElement).isContentEditable === true;
}
