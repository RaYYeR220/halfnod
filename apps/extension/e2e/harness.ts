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

/** Fast scanning keeps the suite short; presses are synced to the highlight, so it stays deterministic. */
export const TEST_INTERVAL_MS = 150;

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
      args: [`--disable-extensions-except=${EXTENSION_DIR}`, `--load-extension=${EXTENSION_DIR}`],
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

/**
 * Waits for an item matching `pattern` to light up and presses the switch in the same frame,
 * so the press lands early inside that item's highlight window.
 */
export async function pressWhenLit(page: Page, pattern: RegExp, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    ({ source, flags }) => {
      const re = new RegExp(source, flags);
      const root = document.querySelector('halfnod-overlay')?.shadowRoot;
      const lit = root?.querySelector<HTMLElement>('.hn-panel .is-lit');
      const label = lit?.dataset.label ?? '';
      return re.test(label);
    },
    { source: pattern.source, flags: pattern.flags },
    { polling: 'raf', timeout },
  );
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
