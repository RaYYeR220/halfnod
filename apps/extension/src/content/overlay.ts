import css from './overlay.css?inline';
import { OVERLAY_TAG } from './harvest';

export interface Overlay {
  host: HTMLElement;
  /** Holds the page marks (outlines). */
  marks: HTMLElement;
  panel: HTMLElement;
  /** Re-attaches the host if the page removed it. */
  mount(): void;
  unmount(): void;
  /**
   * The strip at the bottom of the window kept for the panel (its tallest outside typing, plus margins).
   * Fixed for a window size, so what gets scanned never depends on which menu happens to be on show.
   */
  coveredBottom(): number;
  /** The 120 ms dim that confirms a press. */
  flash(): void;
}

/** Tallest the panel gets outside typing, in vh (the CSS max-height). */
export const PANEL_VH = 48;
/** The panel's bottom offset plus a gap above it, in px. */
const PANEL_MARGIN = 24;

function reservedBottom(innerHeight: number): number {
  return Math.round((innerHeight * PANEL_VH) / 100) + PANEL_MARGIN;
}

const HOST_STYLE = [
  'all: initial',
  'position: fixed',
  'inset: 0',
  'z-index: 2147483647',
  'pointer-events: none',
  'display: block',
  'contain: layout style',
]
  .map((rule) => `${rule} !important`)
  .join(';');

/** Closed shadow root in production; open in the e2e build so tests can read the deck. */
const SHADOW_MODE: ShadowRootMode = import.meta.env.MODE === 'e2e' ? 'open' : 'closed';

function sheet(doc: Document): CSSStyleSheet | null {
  const view = doc.defaultView;
  if (!view || typeof view.CSSStyleSheet !== 'function') return null;
  try {
    const s = new view.CSSStyleSheet();
    s.replaceSync(css);
    return s;
  } catch {
    return null;
  }
}

/**
 * The overlay lives in a shadow root on its own element at the end of <html>, so page styles cannot
 * reach it. Constructable stylesheets keep it working under strict page CSP.
 */
export function createOverlay(doc: Document): Overlay {
  const host = doc.createElement(OVERLAY_TAG);
  host.setAttribute('style', HOST_STYLE);
  const root = host.attachShadow({ mode: SHADOW_MODE });
  const styles = sheet(doc);
  if (styles) root.adoptedStyleSheets = [styles];
  else {
    const style = doc.createElement('style');
    style.textContent = css;
    root.append(style);
  }

  const shell = doc.createElement('div');
  shell.className = 'hn';
  const marks = doc.createElement('div');
  marks.className = 'hn-marks';
  marks.setAttribute('aria-hidden', 'true');
  const panel = doc.createElement('section');
  panel.className = 'hn-panel';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Halfnod');
  panel.setAttribute('lang', 'en');
  shell.append(marks, panel);
  root.append(shell);

  let dimTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    host,
    marks,
    panel,
    mount() {
      if (!host.isConnected) (doc.documentElement ?? doc.body).append(host);
    },
    unmount() {
      host.remove();
    },
    coveredBottom() {
      const view = doc.defaultView;
      if (!host.isConnected || !view) return 0;
      return reservedBottom(view.innerHeight);
    },
    flash() {
      panel.classList.add('is-pressed');
      clearTimeout(dimTimer);
      dimTimer = setTimeout(() => panel.classList.remove('is-pressed'), 120);
    },
  };
}
