import path from 'node:path';
import { chromium, type Browser, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { WEBRTC_ARGS, activate, expect, panelText, pressWhenLit, setGoalFromPopup, setSettings, test, waitForFirstLeaf, waitForItem } from './harness';
import type {} from './phone-harness';

/**
 * Overlay screenshots for design review. Runs only when SCREENS_DIR is set; pictures go there,
 * never into the repository.
 */
const dir = process.env.SCREENS_DIR;
test.skip(!dir, 'set SCREENS_DIR to save overlay screenshots');

const shot = (page: Page, name: string) => page.screenshot({ path: path.join(dir ?? '.', `ext2-${name}.png`) });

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

const exact = (label: string) => new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);

/** Label of the first group at the panel's current level. */
function firstGroup(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const root = document.querySelector('halfnod-overlay')?.shadowRoot;
    return root?.querySelector<HTMLElement>('.hn-panel .hn-item[data-kind="group"]')?.dataset.label ?? null;
  });
}

let phoneBrowser: Browser;

test.beforeAll(async () => {
  if (dir) phoneBrowser = await chromium.launch({ channel: 'chromium', headless: !process.env.HEADED, args: WEBRTC_ARGS });
});

test.afterAll(async () => {
  await phoneBrowser?.close();
});

async function pairPhone(context: BrowserContext, worker: Worker, serverUrl: string): Promise<Page> {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  await options.getByRole('button', { name: 'Pair phone', exact: true }).click();
  const link = (await options.locator('.phone-link').first().textContent({ timeout: 10_000 })) ?? '';
  await options.close();
  const phone = await (await phoneBrowser.newContext()).newPage();
  await phone.goto(`${serverUrl}/phone.html${new URL(link).hash}`);
  await phone.waitForFunction(() => window.phone?.status?.state === 'connected', null, { timeout: 30_000 });
  return phone;
}

test('overlay screenshots', async ({ page, server, worker, context }) => {
  test.setTimeout(300_000);
  await setSettings(worker, { intervalMs: 700, loopsBeforePause: 0, apiBase: server.url, mode: 'halfnod', ui: 'tree', switches: 1 });

  // The page tree at the top level: the likeliest element is its first leaf.
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await waitForFirstLeaf(page, /^Add to cart$/);
  await litIs(page, /^Add to cart$/);
  await shot(page, 'tree');

  // Inside a branch of the tree.
  const group = await firstGroup(page);
  if (group) {
    await pressWhenLit(page, exact(group), 30_000);
    await page.waitForTimeout(300);
    await shot(page, 'tree-branch');
    await hold(page);
  }

  // The A/B deck, still one setting away.
  await setSettings(worker, { ui: 'deck' });
  await litIs(page, /^Click "Add to cart"$/);
  await shot(page, 'deck');
  await setSettings(worker, { mode: 'rowcol', ui: 'tree' });
  await litIs(page, /^Row \d+: .*Add to cart/);
  await shot(page, 'rowcol');
  await setSettings(worker, { mode: 'halfnod' });

  // A goal from the popup: a confident value card on top of the tree.
  server.favour = /search restaurants/i;
  await page.goto(`${server.url}/restaurants.html`);
  await activate(page);
  await setGoalFromPopup(context, worker, '*://127.0.0.1/*restaurants.html', 'restaurants in Paris');
  await page.bringToFront();
  await waitForItem(page, /^Type "Paris" into Search restaurants$/, 30_000);
  await litIs(page, /^Type "Paris" into Search restaurants$/);
  await shot(page, 'value-card');

  // Goal… with a phone paired: say it on the phone, type it, clear it, the task timer.
  const phone = await pairPhone(context, worker, server.url);
  await page.bringToFront();
  await pressWhenLit(page, /^Goal…$/, 60_000);
  await litIs(page, /^Say it on your phone$/);
  await shot(page, 'goal-menu');

  await pressWhenLit(page, /^Type it$/, 30_000);
  await pressWhenLit(page, /^n s h r d l$/, 30_000);
  await pressWhenLit(page, /^r$/, 30_000);
  await litIs(page, /^restaurants$/);
  await shot(page, 'goal-keyboard');
  await hold(page);

  await pressWhenLit(page, /^Goal…$/, 60_000);
  await pressWhenLit(page, /^Say it on your phone$/, 30_000);
  await expect.poll(() => panelText(page)).toContain('Say what you want');
  await page.waitForTimeout(300);
  await shot(page, 'listen');

  await phone.evaluate(() => window.phone.goal('reserve a table in Paris for 2'));
  await expect.poll(() => panelText(page), { timeout: 10_000 }).toContain('Goal: reserve a table in Paris for 2');
  await litIs(page, /^Type "Paris" into Search restaurants$/);
  await shot(page, 'goal-from-phone');
});
