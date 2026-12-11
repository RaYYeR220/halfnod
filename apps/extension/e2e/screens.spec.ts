import path from 'node:path';
import type { Page } from '@playwright/test';
import { activate, pressWhenLit, setSettings, test, waitForCard } from './harness';

/**
 * Overlay screenshots for design review. Runs only when SCREENS_DIR is set; pictures go there,
 * never into the repository.
 */
const dir = process.env.SCREENS_DIR;
test.skip(!dir, 'set SCREENS_DIR to save overlay screenshots');

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(dir ?? '.', `ext-${name}.png`) });

async function litIs(page: Page, pattern: RegExp): Promise<void> {
  await page.waitForFunction(
    ({ source, flags }) => {
      const lit = document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector<HTMLElement>('.hn-panel .is-lit');
      return new RegExp(source, flags).test(lit?.dataset.label ?? '');
    },
    { source: pattern.source, flags: pattern.flags },
    { timeout: 30_000 },
  );
}

async function hold(page: Page): Promise<void> {
  await page.keyboard.down('Space');
  await page.waitForTimeout(1300);
  await page.keyboard.up('Space');
}

test('overlay screenshots', async ({ page, server, worker }) => {
  test.setTimeout(180_000);
  await setSettings(worker, { intervalMs: 700, loopsBeforePause: 0, apiBase: server.url, mode: 'halfnod', ui: 'deck', switches: 1 });
  await page.goto(`${server.url}/shop.html`);
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: '*://127.0.0.1/*' });
    if (tab?.id !== undefined) {
      await chrome.storage.session.set({ [`tab:${tab.id}`]: { active: false, goal: 'Find "trail shoes" in EU 42', prev: [], task: null } });
    }
  });
  await page.reload();
  await activate(page);
  await waitForCard(page, /^Click "Add to cart"$/);
  await litIs(page, /^Click "Add to cart"$/);
  await shot(page, 'deck');

  await pressWhenLit(page, /^Something else$/, 30_000);
  await page.waitForTimeout(200);
  await shot(page, 'something-else');
  await hold(page);

  await pressWhenLit(page, /^Type into Search gear…$/, 30_000);
  await page.waitForTimeout(200);
  await shot(page, 'chips');

  await pressWhenLit(page, /^Keyboard…$/, 30_000);
  await pressWhenLit(page, /^space e t a o i$/, 30_000);
  await pressWhenLit(page, /^t$/, 30_000);
  await litIs(page, /^trail$/);
  await shot(page, 'keyboard');
  await hold(page);

  await pressWhenLit(page, /^Goal…$/, 30_000);
  await page.waitForTimeout(200);
  await shot(page, 'goal');
  await hold(page);

  await setSettings(worker, { mode: 'rowcol' });
  await litIs(page, /^Row \d+: .*Add to cart/);
  await shot(page, 'rowcol');
});
