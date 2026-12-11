import { browser } from 'wxt/browser';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createController } from '../../src/content/controller';
import { attachInput } from '../../src/content/input';
import { createSessionLog } from '../../src/content/session-log';
import { cleanGoalText } from 'web/rtc';
import { EMPTY_TAB, GOAL_SOURCES, toLocalTime, type ContentRequest, type TabState } from '../../src/shared/messages';
import { loadSettings, toBackground, watchSettings } from '../../src/shared/store';

const FONT_FAMILY = 'Halfnod Atkinson';
const FONT_WEIGHTS = [400, 700];

/** Overlay font, fetched through the background so no extension file is exposed to pages. */
function fontLoader(doc: Document): () => void {
  let started = false;
  return () => {
    if (started || typeof FontFace !== 'function' || !doc.fonts) return;
    started = true;
    for (const weight of FONT_WEIGHTS) {
      void toBackground({ type: 'font', weight }).then((reply) => {
        if (!reply) return;
        const bytes = Uint8Array.from(atob(reply.base64), (c) => c.charCodeAt(0));
        const face = new FontFace(FONT_FAMILY, bytes, { weight: String(weight), style: 'normal', display: 'swap' });
        doc.fonts.add(face);
        face.load().catch(() => doc.fonts.delete(face));
      });
    }
  };
}

export default defineContentScript({
  matches: ['<all_urls>'],
  runAt: 'document_idle',
  async main(ctx) {
    let settings = await loadSettings();
    const tab: TabState = (await toBackground({ type: 'tab-state' })) ?? { ...EMPTY_TAB };
    let taskId = tab.task?.id;

    const log = createSessionLog(
      (events) => void toBackground({ type: 'log', events }),
      () => ({ host: location.hostname, task: taskId }),
    );

    const ctl = createController({
      doc: document,
      settings,
      tab,
      sendRank: (body) => toBackground({ type: 'rank', body }),
      updateTab: (patch) => {
        if ('task' in patch) taskId = patch.task?.id;
        void toBackground({ type: 'tab-update', patch });
      },
      loadFonts: fontLoader(document),
      log,
      phoneLink: () => toBackground({ type: 'phone-link' }),
    });

    const detachInput = attachInput(
      window,
      () => settings,
      { active: () => ctl.isActive(), passThrough: (t) => ctl.passThrough(t) },
      { press: (t) => ctl.press(t), next: (t) => ctl.next(t), back: () => ctl.back(), toggle: () => ctl.toggle() },
    );

    const unwatch = watchSettings((s) => {
      settings = s;
      ctl.setSettings(s);
    });

    const onMessage = (msg: ContentRequest, _sender: unknown, sendResponse: (r: unknown) => void): void => {
      switch (msg?.type) {
        case 'set-active':
          if (msg.active) ctl.activate();
          else ctl.deactivate();
          sendResponse(ctl.status());
          return;
        case 'press':
          ctl.press(toLocalTime(msg.tPress), msg.src ? { src: msg.src, lagMs: msg.lagMs } : undefined);
          sendResponse({ ok: ctl.isActive() });
          return;
        case 'status':
          sendResponse(ctl.status());
          return;
        case 'phone':
          ctl.phone(msg.link);
          sendResponse({ ok: true });
          return;
        case 'goal': {
          const text = msg.text === null ? null : cleanGoalText(msg.text);
          if (msg.text !== null && text === null) {
            sendResponse({ ok: true, active: ctl.isActive() });
            return;
          }
          ctl.goal(text, GOAL_SOURCES.includes(msg.src) ? msg.src : 'popup');
          sendResponse({ ok: true, active: ctl.isActive() });
          return;
        }
      }
    };
    browser.runtime.onMessage.addListener(onMessage);

    const onHide = (): void => log.flush();
    window.addEventListener('pagehide', onHide);

    // e2e build only: a test asks which element Halfnod read for a page node by dispatching
    // `halfnod-probe` on it, and finds the answer (the element id, or nothing) on the overlay host.
    const onProbe = (e: Event): void => {
      const node = e.composedPath()[0];
      let id: string | null = null;
      if (node instanceof Element) {
        for (let cur: Element | null = node; cur && !id; cur = cur.parentElement) id = ctl.elementId(cur);
        for (const inner of id ? [] : Array.from(node.querySelectorAll('*'))) {
          id = ctl.elementId(inner);
          if (id) break;
        }
      }
      document.querySelector('halfnod-overlay')?.setAttribute('data-probe', id ?? '');
    };
    if (import.meta.env.MODE === 'e2e') document.addEventListener('halfnod-probe', onProbe, true);

    if (tab.active) ctl.activate();

    ctx.onInvalidated(() => {
      ctl.destroy();
      detachInput();
      unwatch();
      browser.runtime.onMessage.removeListener(onMessage);
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('halfnod-probe', onProbe, true);
    });
  },
});
