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
  /** Height of the panel plus its margin: the strip of the viewport it covers. */
  coveredBottom(): number;
  /** The 120 ms dim that confirms a press. */
  flash(): void;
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
      // Before the first render the panel is empty; assume its usual height.
      if (panel.childElementCount === 0) return 260;
      const r = panel.getBoundingClientRect();
      return r.height > 0 ? Math.max(0, view.innerHeight - r.top) + 8 : 0;
    },
    flash() {
      panel.classList.add('is-pressed');
      clearTimeout(dimTimer);
      dimTimer = setTimeout(() => panel.classList.remove('is-pressed'), 120);
    },
  };
}
