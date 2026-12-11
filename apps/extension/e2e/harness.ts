import { test as base, chromium, expect, type BrowserContext, type Page, type Worker } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { browser } from 'wxt/browser';
import { startServer, type MockServer } from './server';

declare global {
  /** The extension API inside service-worker evaluate() callbacks. */
  const chrome: typeof browser;
}

const here = path.dirname(fileURLToPath(import.meta.url));
/** Built by `wxt build --mode e2e`: same code, but the overlay's shadow root is open so tests can read it. */
export const EXTENSION_DIR = path.resolve(here, '../.output/chrome-mv3-e2e');

/**
 * Real local addresses in ICE candidates (instead of mDNS names), so two browsers on this machine reach
 * each other without an mDNS responder.
 */
export const WEBRTC_ARGS = ['--disable-features=WebRtcHideLocalIpsWithMdns'];

/** Fast scanning keeps the suite short; presses are synced to the highlight, so it stays deterministic. */
export const TEST_INTERVAL_MS = 300;

interface Fixtures {
  server: MockServer;
  context: BrowserContext;
  worker: Worker;
  page: Page;
}

export const test = base.extend<Fixtures>({
  server: async ({}, use) => {
    const server = await startServer();
    await use(server);
    await server.close();
  },
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: !process.env.HEADED,
      viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`, ...WEBRTC_ARGS],
    });
    await use(context);
    await context.close();
  },
  worker: async ({ context }, use) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    await use(worker);
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] ?? (await context.newPage());
    await use(page);
  },
});

export { expect };

/** Writes extension settings through the service worker, as the options page would. */
export async function setSettings(worker: Worker, settings: Record<string, unknown>): Promise<void> {
  await worker.evaluate(async (s) => {
    const cur = ((await chrome.storage.local.get('settings')).settings ?? {}) as Record<string, unknown>;
    await chrome.storage.local.set({ settings: { ...cur, ...s } });
  }, settings);
}

/** Turns Halfnod on with the in-page shortcut, retrying until the content script is listening. */
export async function activate(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 20; attempt++) {
    await page.keyboard.press('Alt+Shift+KeyH');
    try {
      await page.waitForFunction(() => Boolean(document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector('.hn-panel .hn-item')), null, {
        timeout: 750,
      });
      return;
    } catch {
      await page.waitForTimeout(250);
    }
  }
  throw new Error('Halfnod did not turn on');
}

/** Text of the highlighted item in the panel, or null. */
export function litText(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const root = document.querySelector('halfnod-overlay')?.shadowRoot;
    return root?.querySelector<HTMLElement>('.hn-panel .is-lit')?.dataset.label ?? null;
  });
}

export function panelText(page: Page): Promise<string> {
  return page.evaluate(() => document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector('.hn-panel')?.textContent ?? '');
}

/** Resolves on the first frame in which the lit item's label does (want=true) or does not match. */
export async function waitForLit(page: Page, pattern: RegExp, want: boolean, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    ({ source, flags, want }) => {
      const lit = document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector<HTMLElement>('.hn-panel .is-lit');
      return new RegExp(source, flags).test(lit?.dataset.label ?? '') === want;
    },
    { source: pattern.source, flags: pattern.flags, want },
    { polling: 'raf', timeout },
  );
}

/**
 * Presses the switch right after an item matching `pattern` lights up. Waiting for the change
 * (not merely for the item being lit) puts the press at the start of its highlight window.
 */
export async function pressWhenLit(page: Page, pattern: RegExp, timeout = 15_000): Promise<void> {
  await waitForLit(page, pattern, false, timeout);
  await waitForLit(page, pattern, true, timeout);
  await page.keyboard.press('Space');
}

/** Waits until the deck holds a card matching `pattern`. */
export async function waitForCard(page: Page, pattern: RegExp, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    ({ source, flags }) => {
      const re = new RegExp(source, flags);
      const root = document.querySelector('halfnod-overlay')?.shadowRoot;
      return Array.from(root?.querySelectorAll('.hn-card .hn-label') ?? []).some((n) => re.test(n.textContent ?? ''));
    },
    { source: pattern.source, flags: pattern.flags },
    { timeout },
  );
}

/** Waits until the panel shows an item (card, page item or command) whose label matches `pattern`. */
export async function waitForItem(page: Page, pattern: RegExp, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    ({ source, flags }) => {
      const re = new RegExp(source, flags);
      const root = document.querySelector('halfnod-overlay')?.shadowRoot;
      return Array.from(root?.querySelectorAll<HTMLElement>('.hn-panel .hn-item') ?? []).some((n) => re.test(n.dataset.label ?? ''));
    },
    { source: pattern.source, flags: pattern.flags },
    { timeout },
  );
}

/** Label of the first page element (not a card, group or command) at the panel's current level. */
export function firstLeaf(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const root = document.querySelector('halfnod-overlay')?.shadowRoot;
    return root?.querySelector<HTMLElement>('.hn-panel .hn-item[data-kind="element"]')?.dataset.label ?? null;
  });
}

/** Waits until the first page element at the top level is the one matching `pattern` (the tree's likeliest leaf). */
export async function waitForFirstLeaf(page: Page, pattern: RegExp, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    ({ source, flags }) => {
      const root = document.querySelector('halfnod-overlay')?.shadowRoot;
      const crumb = root?.querySelector('.hn-panel .hn-crumb');
      const leaf = root?.querySelector<HTMLElement>('.hn-panel .hn-item[data-kind="element"]');
      return !crumb && new RegExp(source, flags).test(leaf?.dataset.label ?? '');
    },
    { source: pattern.source, flags: pattern.flags },
    { timeout },
  );
}

/** Sets a tab's goal through the background, as the popup does. */
export async function setGoalFromPopup(context: BrowserContext, worker: Worker, urlPattern: string, text: string | null): Promise<void> {
  const helper = await context.newPage();
  await helper.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  await helper.evaluate(
    async ({ urlPattern, text }) => {
      const [tab] = await chrome.tabs.query({ url: urlPattern });
      return chrome.runtime.sendMessage({ type: 'goal', text, src: 'popup', tabId: tab?.id });
    },
    { urlPattern, text },
  );
  await helper.close();
}
