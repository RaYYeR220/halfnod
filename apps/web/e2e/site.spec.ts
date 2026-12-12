import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import hero from '../src/data/hero-task.json' with { type: 'json' };
import numbers from '../src/data/site-numbers.json' with { type: 'json' };

const SITE = ['/', '/bench', '/field', '/privacy'];
const ALL = [...SITE, '/play', '/switch', '/switch/latency'];
const { rowcol, spoken } = numbers.benchmark.methods;
const first = hero.steps[0];

const heroState = (page: Page) => page.evaluate(() => window.__halfnodHero!.state());

/** Waits for the hero to light what the task needs (or anything else) and presses Space. */
async function pressWhen(page: Page, right: boolean): Promise<void> {
  await page.waitForFunction(
    (want) => {
      const s = window.__halfnodHero!.state();
      return (s.phase === 'scan' || s.phase === 'value') && (s.lit === s.wanted) === want;
    },
    right,
    { polling: 20 },
  );
  await page.keyboard.press('Space');
}

/** Shows every section: they rise in as they are scrolled to. */
async function reveal(page: Page): Promise<void> {
  await page.evaluate(() => document.querySelectorAll('.reveal').forEach((n) => n.classList.add('in')));
  await page.waitForTimeout(900);
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the landing is complete: claim, numbers, the landed highlight, every section', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Now the highlight lands.');
    await expect(page.locator('.sub')).toBeVisible();
    const proof = page.locator('.proof');
    await expect(proof).toContainText(`${Math.round(rowcol.mean)} → ${Math.round(spoken.mean)} steps per task`);
    await expect(proof).toContainText(`${spoken.timesFewer.toFixed(1)}× fewer`);
    await expect(page.locator('.claim').getByRole('link', { name: 'Try it in your browser' })).toHaveAttribute('href', '/play');

    const still = page.locator('.still');
    await expect(still.locator('.still-ring')).toBeVisible();
    await expect(still.locator('.still-ring')).toHaveText(`${first.action} · ${first.reg.say.steps} steps`);
    await expect(still.locator('rect').first()).toBeAttached();
    const shot = await still.locator('img').evaluate((im: HTMLImageElement) => im.getBoundingClientRect().height);
    expect(shot).toBeGreaterThan(300);
    const hud = page.locator('.hud');
    await expect(hud.locator('.v:visible').first()).toHaveText(String(hero.totals.say));
    await expect(hud.locator('.v:visible').last()).toHaveText(String(hero.totals.rowcol));
    await expect(page.locator('canvas')).toBeHidden();
    await expect(page.getByRole('button')).toHaveCount(0);

    await page.waitForTimeout(1200);
    const faded = await page.locator('h1, h2, h3, .sec p, .rung').evaluateAll((nodes) =>
      nodes.filter((n) => {
        for (let e: Element | null = n; e; e = e.parentElement) if (Number(getComputedStyle(e).opacity) < 0.3) return true;
        return false;
      }).length,
    );
    expect(faded).toBe(0);
  });
});

test('the hero plays, and a visitor can be the switch', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('canvas.field')).toHaveAttribute('data-live', '');
  await expect.poll(async () => (await heroState(page)).phase).toBe('scan');
  const said = page.locator('p[aria-live="polite"]');

  await page.locator('canvas.field').focus();
  for (const level of first.reg.say.levels.keys()) {
    await pressWhen(page, true);
    if (level === 0) await expect(said).toHaveText('Group chosen.');
  }
  await expect(said).toContainText(first.action);
  await expect(said).toContainText(`Row-column needs ${first.rowcol}.`);
  expect((await heroState(page)).you).toBe(true);
  await expect(page.locator('.hud.is-you .you:visible')).toHaveCount(1);

  // The next page wants a typed value: reach the field, then one press on the card types it.
  await expect.poll(async () => (await heroState(page)).action, { timeout: 15_000 }).toBe(1);
  await pressWhen(page, false);
  await expect(said).toHaveText('Not on the target. The scan goes on.');
  expect(await heroState(page)).toMatchObject({ action: 1, phase: 'scan' });
  while ((await heroState(page)).phase === 'scan') await pressWhen(page, true);
  const card = page.locator('.vcard .vi.lit');
  await expect(card).toContainText('Type "Paris" into Search');
  await pressWhen(page, true);
  await expect(said).toContainText('Typed "Paris" in one press');
  expect((await heroState(page)).typed).toBe(true);
});

test('pause, step and the goal switch', async ({ page }) => {
  await page.goto('/');
  const hud = page.locator('.hud');
  await hud.getByRole('button', { name: 'Pause' }).click();
  await expect(hud.getByRole('button', { name: 'Play' })).toBeVisible();
  const before = await heroState(page);
  await page.waitForTimeout(1500);
  expect(await heroState(page)).toEqual(before);
  await hud.getByRole('button', { name: 'Step', exact: true }).click();
  expect(await heroState(page)).not.toEqual(before);
  const full = hud.getByRole('radio', { name: /Full sentence/ });
  await hud.getByRole('radio', { name: /Short goal/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(full).toBeFocused();
  await expect(full).toHaveAttribute('aria-checked', 'true');
  expect((await heroState(page)).phase).toBe('intro');
});

test('reduced motion gets a still of the value card, stepped by hand', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await expect(page.locator('.vcard .vi.lit')).toContainText('Type "Paris" into Search');
  await expect(page.locator('.hud').getByRole('button', { name: 'Pause' })).toHaveCount(0);
  const before = await heroState(page);
  await page.waitForTimeout(1600);
  expect(await heroState(page)).toEqual(before);
  await page.locator('.hud').getByRole('button', { name: 'Step', exact: true }).click();
  expect((await heroState(page)).typed).toBe(true);
});

test('nothing in the first screen moves while the page loads', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) if (!e.hadRecentInput) w.shift += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await page.goto('/');
  await page.waitForTimeout(4000);
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThan(0.01);
});

test('every link on the site resolves', async ({ page, request }) => {
  const inside = new Set<string>();
  const outside = new Set<string>();
  for (const path of SITE) {
    await page.goto(path);
    for (const href of await page.locator('a[href]').evaluateAll((as) => as.map((a) => a.getAttribute('href')!))) {
      if (/^https?:/.test(href)) outside.add(href);
      else inside.add(href.startsWith('#') ? `${path}${href}` : href);
    }
  }
  for (const href of inside) {
    const [path, hash] = href.split('#');
    const res = await request.get(path);
    expect(res.status(), href).toBe(200);
    if (hash) expect(await res.text(), href).toContain(`id="${hash}"`);
  }
  for (const path of ['/play', '/bench', '/field', '/privacy', '/switch']) expect([...inside]).toContain(path);
  expect([...outside]).toContain('https://github.com/RaYYeR220/halfnod');
  expect([...outside]).toContain('https://github.com/RaYYeR220/halfnod/releases/latest');
  for (const href of outside) expect(href).toMatch(/^https:\/\/github\.com\/RaYYeR220\/halfnod(\/|$)/);
});

test('field notes say plainly that there are no results yet', async ({ page }) => {
  test.skip(numbers.field !== null, 'field sessions have been logged');
  await page.goto('/field');
  await expect(page.locator('.page-head')).toContainText('Results pending');
  await expect(page.locator('#sessions')).toContainText('No session has been logged yet.');
  await expect(page.locator('#sessions dd.is-empty')).toHaveCount(4);
  await expect(page.locator('#sessions table')).toHaveCount(0);
  await expect(page.locator('#honest')).toContainText('the builder is not a switch user');
  await page.goto('/');
  await expect(page.locator('#field-notes')).toContainText('Results pending');
});

test('titles, descriptions, canonical addresses and the share image', async ({ page, request }) => {
  const titles = new Set<string>();
  for (const path of SITE) {
    await page.goto(path);
    titles.add(await page.title());
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `https://halfnod.vercel.app${path === '/' ? '' : path}`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /.{60,}/);
    await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', 'https://halfnod.vercel.app/og.png');
    await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary_large_image');
  }
  expect(titles.size).toBe(SITE.length);
  const image = await request.get('/og.png');
  expect(image.headers()['content-type']).toBe('image/png');
  for (const icon of ['/favicon.ico', '/icon.svg', '/apple-icon.png']) expect((await request.get(icon)).status(), icon).toBe(200);
});

for (const [name, width] of [
  ['desktop', 1440],
  ['phone', 390],
] as const) {
  test(`no serious accessibility problem, no console error, no sideways scroll (${name})`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    page.on('pageerror', (e) => errors.push(String(e)));
    for (const path of ALL) {
      await page.goto(path);
      if (path === '/play') await page.getByRole('button', { name: 'Start', exact: true }).click();
      await reveal(page);
      const { violations } = await new AxeBuilder({ page }).analyze();
      const serious = violations
        .filter((v) => v.impact === 'serious' || v.impact === 'critical')
        .map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 5).join(' | ')}`);
      expect(serious).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
    }
    expect(errors).toEqual([]);
  });
}
