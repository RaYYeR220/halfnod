import { expect, test, type Page } from '@playwright/test';

type HookState = NonNullable<Window['__halfnodPlay']> extends { state(): infer S } ? S : never;

const state = (page: Page) => page.evaluate(() => window.__halfnodPlay!.state());

/** Presses Space like a perfect presser, reading what is lit and what to press from the page's own hook. */
async function pressThrough(page: Page): Promise<HookState> {
  let st = await state(page);
  for (let i = 0; i < 2000 && st.phase !== 'done'; i++) {
    if (st.wanted === 'resume' || (typeof st.wanted === 'number' && st.lit === st.wanted && st.msLeft > 250)) {
      await page.keyboard.press('Space');
      await page.waitForTimeout(120);
    } else {
      await page.waitForTimeout(60);
    }
    st = await state(page);
  }
  return st;
}

test('a perfect presser on the hero task reaches the result card with the measured Halfnod steps', async ({ page }) => {
  await page.goto('/play');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  await expect(page.locator('.pl-stage')).toBeFocused();
  const end = await pressThrough(page);
  expect(end.phase).toBe('done');
  const heading = page.getByRole('heading', { level: 2, name: /finished in \d+ steps/ });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();
  await expect(heading).toContainText('32 steps');
  await expect(page.getByRole('button', { name: 'Try it with standard scanning' })).toBeVisible();
});

test('the switch key is only the switch while the page has focus, and Escape leaves', async ({ page }) => {
  await page.goto('/play');
  await page.getByRole('button', { name: 'Start', exact: true }).click();
  const stage = page.locator('.pl-stage');
  await expect(stage).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(stage).not.toBeFocused();
  await expect(page.getByRole('button', { name: 'Press', exact: true })).toBeFocused();
  // Outside the play area Space is the page's own key again.
  await page.locator('h1').click();
  const before = (await state(page)).presses;
  await page.keyboard.press('Space');
  await page.waitForTimeout(200);
  expect((await state(page)).presses).toBe(before);
});

test('the dark look is the default; the light one comes from the toggle or ?theme=a', async ({ page }) => {
  await page.goto('/play');
  const play = page.locator('.play');
  const toggle = page.getByRole('button', { name: 'Dark look' });
  await expect(play).toHaveAttribute('data-theme', 'b');
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.click();
  await expect(play).toHaveAttribute('data-theme', 'a');
  await expect(page).toHaveURL(/theme=a/);
  await page.reload();
  await expect(play).toHaveAttribute('data-theme', 'a');
  await toggle.click();
  await expect(play).toHaveAttribute('data-theme', 'b');
  await expect(page).not.toHaveURL(/theme=/);
});

test('the page is not indexed and credits the dataset', async ({ page }) => {
  await page.goto('/play');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('footer')).toContainText('Multimodal-Mind2Web');
  await expect(page.locator('footer')).toContainText('OpenRAIL');
});
