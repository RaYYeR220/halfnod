import { readFile } from 'node:fs/promises';
import { TEST_INTERVAL_MS, activate, expect, litText, panelText, pressWhenLit, setSettings, test, waitForCard, waitForLit } from './harness';

test.beforeEach(async ({ worker, server }) => {
  await setSettings(worker, { intervalMs: TEST_INTERVAL_MS, loopsBeforePause: 0, apiBase: server.url, mode: 'halfnod', switches: 1 });
});

test('one press on the predicted card adds to cart; row-column reaches it by rows', async ({ page, server, worker }) => {
  await page.goto(`${server.url}/shop.html`);
  await activate(page);

  await waitForCard(page, /^Click "Add to cart"$/);
  await pressWhenLit(page, /^Click "Add to cart"$/);
  await expect(page.locator('#cart')).toHaveText('Cart (1)');

  const sent = server.requests.at(-1);
  expect(sent?.host).toBe('127.0.0.1');
  expect(sent?.cands.length).toBeGreaterThan(0);
  for (const c of sent?.cands ?? []) {
    expect(c.el.text.length).toBeLessThanOrEqual(60);
    expect(JSON.stringify(c.el)).not.toContain('href');
  }

  await setSettings(worker, { mode: 'rowcol' });
  await page.waitForFunction(() => /Row-column/.test(document.querySelector('halfnod-overlay')?.shadowRoot?.textContent ?? ''));
  await pressWhenLit(page, /^Row \d+: .*Add to cart/);
  await pressWhenLit(page, /^Add to cart$/);
  await expect(page.locator('#cart')).toHaveText('Cart (2)');
});

test('Space is the switch while on, and types normally into a field once paused', async ({ page, server }) => {
  await page.goto(`${server.url}/shop.html`);
  const note = page.locator('#note');

  await activate(page);
  await note.click();
  await pressWhenLit(page, /^Pause$/);
  await expect.poll(() => panelText(page)).toContain('Paused');
  await expect(note).toHaveValue('');

  await note.click();
  await page.keyboard.type('a b');
  await expect(note).toHaveValue('a b');
});

test('acts on the live button when the page re-renders it while scanning', async ({ page, server }) => {
  await page.goto(`${server.url}/rerender.html?every=300&onkey=rerender`);
  await activate(page);
  await waitForCard(page, /^Click "Add to cart"$/);
  await pressWhenLit(page, /^Click "Add to cart"$/);
  await expect(page.locator('#cart')).toHaveText('Cart (1)');
  await expect(page.locator('#removed')).toHaveText('Removed (0)');
});

test('does nothing and rescans when the chosen button is gone', async ({ page, server }) => {
  await page.goto(`${server.url}/rerender.html?every=100000&onkey=vanish`);
  await activate(page);
  await waitForCard(page, /^Click "Add to cart"$/);
  await pressWhenLit(page, /^Click "Add to cart"$/);
  await expect.poll(() => panelText(page)).toContain('That part of the page changed');
  await expect(page.locator('#cart')).toHaveText('Cart (0)');
  await expect(page.locator('#removed')).toHaveText('Removed (0)');
  await expect.poll(() => panelText(page)).not.toContain('Add to cart');
});

test('a page with a password field is never sent to the API', async ({ page, server }) => {
  await page.goto(`${server.url}/login.html`);
  await activate(page);
  await expect.poll(() => panelText(page)).toContain('password field');
  await page.waitForTimeout(1000);
  expect(server.requests).toHaveLength(0);
});

test('when the API refuses, scanning goes on with local predictions', async ({ page, server }) => {
  server.mode = 'budget';
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await expect.poll(() => panelText(page)).toContain('AI paused — local predictions');
  expect(server.requests.length).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => document.querySelectorAll('halfnod-overlay')[0]?.shadowRoot?.querySelectorAll('.hn-card').length)).toBeGreaterThan(0);
});

test('the background toggle turns Halfnod on, and it stays on after navigating', async ({ page, server, context, worker }) => {
  await page.goto(`${server.url}/shop.html`);
  const extensionId = new URL(worker.url()).host;
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  const toggled = await options.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: '*://127.0.0.1/*shop.html' });
    return chrome.runtime.sendMessage({ type: 'toggle', tabId: tab?.id });
  });
  expect(toggled).toEqual({ active: true });
  await options.close();
  await page.bringToFront();
  await expect.poll(() => panelText(page)).toContain('Halfnod');

  await page.goto(`${server.url}/rerender.html`);
  await expect.poll(() => panelText(page), { timeout: 10_000 }).toContain('Add to cart');
});

test('a press message from the extension selects what is lit at the press time', async ({ page, server, worker }) => {
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await waitForCard(page, /^Click "Add to cart"$/);
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: '*://127.0.0.1/*shop.html' }))[0]?.id);
  await waitForLit(page, /^Click "Add to cart"$/, false);
  await waitForLit(page, /^Click "Add to cart"$/, true);
  const reply = await worker.evaluate(
    (id) => chrome.tabs.sendMessage(id as number, { type: 'press', tPress: performance.timeOrigin + performance.now() }),
    tabId,
  );
  expect(reply).toEqual({ ok: true });
  await expect(page.locator('#cart')).toHaveText('Cart (1)');
});

test('two switches: Tab moves the highlight, Space selects', async ({ page, server, worker }) => {
  await setSettings(worker, { switches: 2 });
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  // Model refinements land when the scan wraps around, so keep moving until the card shows up.
  for (let i = 0; i < 40 && (await litText(page)) !== 'Click "Add to cart"'; i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(40);
  }
  expect(await litText(page)).toBe('Click "Add to cart"');
  await page.keyboard.press('Space');
  await expect(page.locator('#cart')).toHaveText('Cart (1)');
});

test('the options page changes settings and exports the session log', async ({ page, server, context, worker }) => {
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await pressWhenLit(page, /^Click "Add to cart"$/);
  await expect(page.locator('#cart')).toHaveText('Cart (1)');
  await page.keyboard.press('Alt+Shift+KeyH');
  await expect.poll(() => page.evaluate(() => Boolean(document.querySelector('halfnod-overlay')))).toBe(false);

  const extensionId = new URL(worker.url()).host;
  const options = await context.newPage();
  const errors: string[] = [];
  options.on('pageerror', (e) => errors.push(e.message));
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.getByLabel('Row-column: the standard scan, for comparison').check();
  await expect
    .poll(() => worker.evaluate(async () => ((await chrome.storage.local.get('settings')).settings as { mode?: string } | undefined)?.mode))
    .toBe('rowcol');

  await expect(options.getByText(/\d+ events recorded/)).not.toHaveText(/^0 events/);
  const download = options.waitForEvent('download');
  await options.getByRole('button', { name: 'Export as JSON' }).click();
  const file = await (await download).path();
  const exported = JSON.parse(await readFile(file, 'utf8')) as { format: string; events: { kind: string; label?: string }[] };
  expect(exported.format).toBe('halfnod-session/1');
  const kinds = new Set(exported.events.map((e) => e.kind));
  for (const k of ['activate', 'press', 'select', 'action', 'deactivate']) expect(kinds).toContain(k);
  expect(exported.events.find((e) => e.kind === 'select')?.label).toBe('Click "Add to cart"');

  const popup = await context.newPage();
  popup.on('pageerror', (e) => errors.push(e.message));
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByRole('heading', { name: 'Halfnod' })).toBeVisible();
  expect(errors).toEqual([]);
});
