import { chromium, type Browser } from '@playwright/test';
import { WEBRTC_ARGS, expect, setSettings, test } from './harness';

/** The timing check on the options page, answered alternately with Space and with the phone switch. */

declare global {
  interface Window {
    phone: { status: { state: string } | null; press(delayMs?: number): number };
  }
}

let phoneBrowser: Browser;

test.beforeAll(async () => {
  phoneBrowser = await chromium.launch({ channel: 'chromium', headless: !process.env.HEADED, args: WEBRTC_ARGS });
});

test.afterAll(async () => {
  await phoneBrowser?.close();
});

test('the timing check takes Space and phone presses and sets the interval', async ({ context, server, worker }) => {
  test.setTimeout(180_000);
  await setSettings(worker, { intervalMs: 1000, apiBase: server.url });

  const options = await context.newPage();
  await options.goto(`chrome-extension://${new URL(worker.url()).host}/options.html`);
  await options.getByRole('button', { name: 'Pair phone', exact: true }).click();
  const link = (await options.locator('.phone-link').first().textContent()) ?? '';
  const phone = await (await phoneBrowser.newContext()).newPage();
  await phone.goto(`${server.url}/phone.html${new URL(link).hash}`);
  await phone.waitForFunction(() => window.phone?.status?.state === 'connected', null, { timeout: 30_000 });
  await expect(options.locator('.phone-status')).toContainText('Phone connected', { timeout: 15_000 });

  await options.getByRole('button', { name: 'Start the timing check' }).click();
  for (let i = 1; i <= 12; i++) {
    await expect(options.locator('#cal-status')).toContainText(`Try ${i} of 12`, { timeout: 15_000 });
    await options.locator('.cal-box.is-lit.is-target').waitFor({ timeout: 15_000 });
    if (i % 2) await options.keyboard.press('Space');
    else await phone.evaluate(() => window.phone.press());
  }

  const result = options.getByRole('status').filter({ hasText: 'You pressed in time' });
  await expect(result).toContainText('You pressed in time on 12 of 12 tries', { timeout: 15_000 });
  const saved = await worker.evaluate(
    async () => (await chrome.storage.local.get('settings')).settings as { intervalMs: number; calibration: { recommendedMs: number; p90Ms: number } },
  );
  // Automated presses come within a few hundred ms of the target lighting, so the suggestion is short.
  expect(saved.calibration).toMatchObject({ trials: 12, hits: 12 });
  expect(saved.intervalMs).toBe(saved.calibration.recommendedMs);
  expect(saved.intervalMs).toBeGreaterThanOrEqual(400);
  expect(saved.intervalMs).toBeLessThan(1000);
  expect(saved.intervalMs % 50).toBe(0);
  await expect(result).toContainText(`now stays lit for ${(saved.intervalMs / 1000).toFixed(2)} s (it was 1.00 s)`);

  await options.getByRole('button', { name: 'Put back 1.00 s' }).click();
  await expect.poll(async () => (await worker.evaluate(async () => (await chrome.storage.local.get('settings')).settings as { intervalMs: number })).intervalMs).toBe(1000);
});
