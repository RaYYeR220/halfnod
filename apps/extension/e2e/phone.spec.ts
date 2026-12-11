import { chromium, type Browser, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { WEBRTC_ARGS, activate, expect, panelText, setSettings, test, waitForCard, waitForLit } from './harness';

/**
 * The phone switch end to end: the unpacked extension pairs through its options page, a second browser
 * plays the phone over a real WebRTC data channel, and signaling runs through the site's /api/signal code.
 */

/** Shorter than the injected delay: an uncorrected press would land on a later item. */
const INTERVAL_MS = 250;
const DELAY_MS = 300;
const CARD = /^Click "Add to cart"$/;

declare global {
  interface Window {
    phone: { status: { state: string } | null; press(delayMs?: number): number; pause(): void; resume(): void };
  }
}

interface PhoneLinkStatus {
  state: string;
  link: string;
  oneWayMs: number | null;
  offsetMs: number | null;
}

let phoneBrowser: Browser;

test.beforeAll(async () => {
  phoneBrowser = await chromium.launch({ channel: 'chromium', headless: !process.env.HEADED, args: WEBRTC_ARGS });
});

test.afterAll(async () => {
  await phoneBrowser?.close();
});

function linkStatus(worker: Worker): Promise<PhoneLinkStatus | null> {
  return worker.evaluate(async () => ((await chrome.storage.session.get('phone')).phone as PhoneLinkStatus | undefined) ?? null);
}

/** Pairs from the options page, as a person would, and returns the pairing room. */
async function pairFromOptions(context: BrowserContext, worker: Worker): Promise<string> {
  const options = await context.newPage();
  await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  await options.getByRole('button', { name: 'Pair phone', exact: true }).click();
  const link = await options.locator('.phone-link').first().textContent({ timeout: 10_000 });
  await expect(options.locator('.phone-status')).toContainText('Waiting for the phone');
  await options.close();
  const room = new URLSearchParams(new URL(link ?? '').hash.slice(1)).get('room');
  expect(room).toMatch(/^[a-z2-7]{26}$/);
  return room as string;
}

async function openPhone(serverUrl: string, room: string): Promise<Page> {
  const phone = await (await phoneBrowser.newContext()).newPage();
  await phone.goto(`${serverUrl}/phone.html#room=${room}`);
  await phone.waitForFunction(() => window.phone?.status?.state === 'connected', null, { timeout: 30_000 });
  return phone;
}

function isPaused(page: Page): Promise<boolean> {
  return page.evaluate(() => Boolean(document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector('.hn-panel.is-paused')));
}

type LogEntry = { kind: string; src?: string; lagMs?: number; lit?: string | null; label?: string };

function phoneLog(worker: Worker): Promise<LogEntry[]> {
  return worker.evaluate(async () => {
    const log = ((await chrome.storage.local.get('sessionLog')).sessionLog ?? []) as LogEntry[];
    return log.filter((e) => e.src === 'phone' || e.kind === 'phone' || (e.kind === 'select' && /Add to cart/.test(e.label ?? '')));
  });
}

test('a phone press that arrives 300 ms late selects what was lit when it was pressed', async ({ context, page, server, worker }) => {
  test.setTimeout(120_000);
  await setSettings(worker, { intervalMs: INTERVAL_MS, loopsBeforePause: 0, apiBase: server.url, mode: 'halfnod', switches: 1 });

  const room = await pairFromOptions(context, worker);
  const phone = await openPhone(server.url, room);
  await expect.poll(async () => (await linkStatus(worker))?.state, { timeout: 15_000 }).toBe('connected');
  // Clock sync has run: presses are now placed by when they were made.
  await expect.poll(async () => (await linkStatus(worker))?.offsetMs ?? null, { timeout: 15_000 }).not.toBeNull();

  await page.bringToFront();
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await waitForCard(page, CARD);
  await waitForLit(page, CARD, false);
  await waitForLit(page, CARD, true);
  // Pressed now, delivered 300 ms later: by then the highlight has moved past the card.
  await phone.evaluate((d) => window.phone.press(d), DELAY_MS);
  await expect(page.locator('#cart')).toHaveText('Cart (1)');

  await expect.poll(async () => (await phoneLog(worker)).some((e) => e.kind === 'press'), { timeout: 10_000 }).toBe(true);
  const press = (await phoneLog(worker)).find((e) => e.kind === 'press');
  expect(press?.lagMs).toBeGreaterThanOrEqual(DELAY_MS - 5);
  expect(press?.lagMs).toBeGreaterThan(INTERVAL_MS);
  expect(press?.lit).toBeTruthy();
});

test('a dropped phone pauses scanning, the keyboard still works, and the phone comes back without pairing again', async ({
  context,
  page,
  server,
  worker,
}) => {
  test.setTimeout(120_000);
  await setSettings(worker, { intervalMs: 400, loopsBeforePause: 0, apiBase: server.url, mode: 'halfnod', switches: 1 });

  const room = await pairFromOptions(context, worker);
  const phone = await openPhone(server.url, room);
  await page.bringToFront();
  await page.goto(`${server.url}/shop.html`);
  await activate(page);
  await waitForCard(page, CARD);
  expect(await isPaused(page)).toBe(false);

  // The phone's screen locks: its page says bye and lets go of the link.
  await phone.evaluate(() => window.phone.pause());
  await expect.poll(() => panelText(page), { timeout: 10_000 }).toContain('Phone disconnected — keyboard still works');
  expect(await isPaused(page)).toBe(true);
  expect((await linkStatus(worker))?.link).toBe('disconnected');

  // Space still resumes scanning.
  await page.keyboard.press('Space');
  await expect.poll(() => isPaused(page)).toBe(false);

  // Screen back on: same room, no new pairing.
  await phone.evaluate(() => window.phone.resume());
  await phone.waitForFunction(() => window.phone.status?.state === 'connected', null, { timeout: 30_000 });
  await expect.poll(async () => (await linkStatus(worker))?.state, { timeout: 15_000 }).toBe('connected');
  await expect.poll(() => panelText(page), { timeout: 10_000 }).not.toContain('Phone disconnected');
  expect(await worker.evaluate(async () => ((await chrome.storage.local.get('settings')).settings as { phoneRoom?: string }).phoneRoom)).toBe(room);
});

test('a phone press turns Halfnod on in a tab where it is off', async ({ context, page, server, worker }) => {
  test.setTimeout(120_000);
  await setSettings(worker, { intervalMs: 400, loopsBeforePause: 0, apiBase: server.url, mode: 'halfnod', switches: 1 });
  const room = await pairFromOptions(context, worker);
  const phone = await openPhone(server.url, room);
  await expect.poll(async () => (await linkStatus(worker))?.state, { timeout: 15_000 }).toBe('connected');

  await page.bringToFront();
  await page.goto(`${server.url}/shop.html`);
  await page.waitForTimeout(500);
  await phone.evaluate(() => window.phone.press());
  await page.waitForFunction(() => Boolean(document.querySelector('halfnod-overlay')?.shadowRoot?.querySelector('.hn-panel .hn-item')), null, {
    timeout: 10_000,
  });
  await expect(page.locator('#cart')).toHaveText('Cart (0)');
});
