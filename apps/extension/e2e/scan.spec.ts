import { readFile } from 'node:fs/promises';
import {
  TEST_INTERVAL_MS,
  activate,
  expect,
  firstLeaf,
  litText,
  panelText,
  pressWhenLit,
  setGoalFromPopup,
  setSettings,
  test,
  waitForCard,
  waitForFirstLeaf,
  waitForItem,
  waitForLit,
} from './harness';

const ADD = /^Add to cart$/;

test.beforeEach(async ({ worker, server }) => {
  await setSettings(worker, { intervalMs: TEST_INTERVAL_MS, loopsBeforePause: 0, apiBase: server.url, mode: 'halfnod', ui: 'tree', switches: 1 });
});

test('one press on the top prediction (the first tree leaf) adds to cart; row-column reaches it by rows', async ({ page, server, worker }) => {
  await page.goto(`${server.url}/shop.html`);
  await activate(page);

  // The page tree is the top level: no deck, no "Something else", and the likeliest element is its first leaf.
  await waitForFirstLeaf(page, ADD);
  expect(await panelText(page)).not.toContain('Something else');
  expect(await page.evaluate(() => document.querySelector('halfnod-overlay')?.shadowRoot?.querySelectorAll('.hn-card').length)).toBe(0);
  await pressWhenLit(page, ADD);
  await expect(page.locator('#cart')).toHaveText('Cart (1)');

  const sent = server.requests.at(-1);
  expect(sent).not.toHaveProperty('host');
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

test('row-column mode never asks the ranking API and shows no AI status', async ({ page, server, worker }) => {
  await setSettings(worker, { mode: 'rowcol' });
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await expect.poll(() => panelText(page)).toContain('Row-column');
  await pressWhenLit(page, /^Row \d+: .*Add to cart/);
  await pressWhenLit(page, /^Add to cart$/);
  await expect(page.locator('#cart')).toHaveText('Cart (1)');
  await page.waitForTimeout(500);
  expect(server.requests).toHaveLength(0);
  expect(await panelText(page)).not.toContain('AI ');
});

test('after typing, the field and its button stay in the scan: what is scanned does not depend on the keyboard', async ({ page, server, worker }) => {
  await setSettings(worker, { mode: 'rowcol' });
  await page.goto(`${server.url}/lowform.html`);
  await activate(page);
  await pressWhenLit(page, /^Row \d+: City · Find$/);
  await pressWhenLit(page, /^City$/);
  await pressWhenLit(page, /^space e t a o i$/);
  await pressWhenLit(page, /^a$/);
  await pressWhenLit(page, /Done$/);
  await pressWhenLit(page, /^Done$/);
  await expect(page.locator('input[name=city]')).toHaveValue('a');
  // Straight back in the main menu, without Next page.
  await pressWhenLit(page, /^Row \d+: City · Find$/);
  await pressWhenLit(page, /^Find$/);
  await expect(page.locator('#out')).toHaveText('Searched: a');
});

test('the deck UI is still there for comparison sessions', async ({ page, server, worker }) => {
  await setSettings(worker, { ui: 'deck' });
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await waitForCard(page, /^Click "Add to cart"$/);
  expect(await panelText(page)).toContain('Something else');
  await pressWhenLit(page, /^Click "Add to cart"$/);
  await expect(page.locator('#cart')).toHaveText('Cart (1)');
});

test('a confident value card types the value from the goal in one press', async ({ page, server, context, worker }) => {
  server.favour = /search restaurants/i;
  await page.goto(`${server.url}/restaurants.html`);
  await activate(page);
  await setGoalFromPopup(context, worker, '*://127.0.0.1/*restaurants.html', 'restaurants in Paris');
  await page.bringToFront();
  await expect.poll(() => panelText(page)).toContain('Goal: restaurants in Paris');

  const CARD = /^Type "Paris" into Search restaurants$/;
  await waitForItem(page, CARD);
  // The value card sits above the page tree.
  expect(await page.evaluate(() => document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector<HTMLElement>('.hn-panel .hn-item')?.dataset.kind)).toBe('value');
  await pressWhenLit(page, CARD);
  await expect(page.locator('#q')).toHaveValue('Paris');
  // The model was asked with the goal.
  expect(server.requests.some((r) => r.goal === 'restaurants in Paris')).toBe(true);
  // Without the goal there is nothing to be confident about typing: no card.
  await setGoalFromPopup(context, worker, '*://127.0.0.1/*restaurants.html', null);
  await page.bringToFront();
  await expect.poll(() => panelText(page)).toContain('Goal: none');
  await expect.poll(() => page.evaluate(() => document.querySelector('halfnod-overlay')?.shadowRoot?.querySelectorAll('.hn-value').length)).toBe(0);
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
  await waitForItem(page, ADD);
  await pressWhenLit(page, ADD);
  await expect(page.locator('#cart')).toHaveText('Cart (1)');
  await expect(page.locator('#removed')).toHaveText('Removed (0)');
});

test('does nothing and rescans when the chosen button is gone', async ({ page, server }) => {
  await page.goto(`${server.url}/rerender.html?every=100000&onkey=vanish`);
  await activate(page);
  await waitForItem(page, ADD);
  await pressWhenLit(page, ADD);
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

type AiEvent = { kind: string; ok?: boolean; reason?: string; ms?: number };
const aiEvents = (worker: Parameters<typeof setSettings>[0]) =>
  worker.evaluate(async () => (((await chrome.storage.local.get('sessionLog')).sessionLog ?? []) as AiEvent[]).filter((e) => e.kind === 'ai'));

test('when the API refuses, scanning goes on with local predictions, and the log says why', async ({ page, server, worker }) => {
  server.mode = 'budget';
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await expect.poll(() => panelText(page)).toContain('AI paused — local predictions');
  expect(server.requests.length).toBeGreaterThan(0);
  await expect.poll(() => firstLeaf(page)).not.toBeNull();
  await expect.poll(async () => (await aiEvents(worker)).at(-1), { timeout: 10_000 }).toMatchObject({ ok: false, reason: 'budget' });
});

test('an unreadable model answer is asked again shortly, not after a minute', async ({ page, server, worker }) => {
  server.mode = 'malformed-once';
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await expect.poll(async () => (await aiEvents(worker)).find((e) => e.ok === false), { timeout: 10_000 }).toMatchObject({ reason: 'model' });
  await expect.poll(() => server.requests.length, { timeout: 8000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(() => panelText(page), { timeout: 8000 }).toContain('AI on');
});

test('the log keeps how long each model answer took', async ({ page, server, worker }) => {
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  const last = async () => (await aiEvents(worker)).at(-1);
  await expect.poll(last, { timeout: 10_000 }).toMatchObject({ ok: true });
  expect((await last())?.ms).toBeGreaterThanOrEqual(0);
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
  await waitForFirstLeaf(page, ADD);
  const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: '*://127.0.0.1/*shop.html' }))[0]?.id);
  await waitForLit(page, ADD, false);
  await waitForLit(page, ADD, true);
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
  for (let i = 0; i < 40 && (await litText(page)) !== 'Add to cart'; i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(40);
  }
  expect(await litText(page)).toBe('Add to cart');
  await page.keyboard.press('Space');
  await expect(page.locator('#cart')).toHaveText('Cart (1)');
});

test('the options page changes settings and exports the session log', async ({ page, server, context, worker }) => {
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await pressWhenLit(page, ADD);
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
  const exported = JSON.parse(await readFile(file, 'utf8')) as { format: string; events: { kind: string; label?: string; ui?: string }[] };
  expect(exported.format).toBe('halfnod-session/2');
  const kinds = new Set(exported.events.map((e) => e.kind));
  for (const k of ['activate', 'press', 'select', 'action', 'deactivate']) expect(kinds).toContain(k);
  expect(exported.events.find((e) => e.kind === 'select')?.label).toBe('Add to cart');
  expect(exported.events.find((e) => e.kind === 'activate')?.ui).toBe('tree');

  const popup = await context.newPage();
  popup.on('pageerror', (e) => errors.push(e.message));
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.getByRole('heading', { name: 'Halfnod' })).toBeVisible();
  expect(errors).toEqual([]);
});
