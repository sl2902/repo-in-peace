import { expect, test, type Page } from './fixtures';

/**
 * Next and Back during the tour's screen changes (guided-tour spec): locked on the landing, boot and digging screens and until the
 * opening move has settled, and while a real pull request is being opened; a step change in progress takes no second press. Pause and
 * Exit always work. Back into the intro plays it over the open graveyard. The dev server's pull requests are fake (RIP_FAKE_PRS=1).
 */
const progress = (page: Page) => page.locator('.tour-progress');
const next = (page: Page) => page.getByRole('button', { name: 'Next' });
const back = (page: Page) => page.getByRole('button', { name: 'Back' });
const stepNow = async (page: Page): Promise<number> => Number(((await progress(page).textContent()) ?? '0').split(' ')[0]);

async function takeTheTour(page: Page, address = '/'): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(address);
  await page.getByRole('button', { name: 'Take the tour' }).click();
}

test('on the boot and digging screens Next and Back are disabled, with a reason, and Right/Left do nothing; in the graveyard they work', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await takeTheTour(page);
  const boot = page.getByRole('main').filter({ hasText: 'RIP/OS' });
  await expect(boot).toBeVisible();
  await expect(next(page)).toBeDisabled();
  await expect(back(page)).toBeDisabled();
  await expect(next(page)).toHaveAttribute('title', 'Wait for the graveyard to open');
  await next(page).click({ force: true }); // a press on the disabled button
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  expect(await stepNow(page)).toBe(1);
  await expect(page.getByRole('button', { name: 'Pause' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Exit tour' })).toBeEnabled();
  // Through the digging screen to the graveyard: still locked until the intro's opening has settled, then Next works.
  await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
  await expect(next(page)).toBeEnabled({ timeout: 30_000 });
  expect(await stepNow(page)).toBe(1);
  await next(page).click();
  await expect(progress(page)).toContainText('2 /');
  await expect(page.locator('.tour')).toBeVisible();
  expect(errors).toEqual([]);
});

test('from step 2, Back plays the intro over the open graveyard, with no boot or digging screen', async ({ page }) => {
  test.setTimeout(120_000);
  await takeTheTour(page);
  await expect(progress(page)).toContainText('2 /', { timeout: 60_000 });
  const screens: string[] = [];
  await page.exposeFunction('__screen', (s: string) => screens.push(s));
  await page.evaluate(() => {
    new MutationObserver(() => {
      const w = window as unknown as { __screen: (s: string) => void };
      if (document.body.innerText.includes('RIP/OS')) w.__screen('boot');
      if (document.querySelector('.digging')) w.__screen('digging');
      if (document.querySelector('main.landing')) w.__screen('landing');
    }).observe(document.body, { childList: true, subtree: true });
  });
  await back(page).click();
  await expect(progress(page)).toContainText('1 /');
  await expect(page.locator('.tour-caption')).toHaveAttribute('data-step', 'intro');
  await page.waitForTimeout(2500);
  expect(screens).toEqual([]);
  expect(new URL(page.url()).searchParams.get('graveyard')).toBe('demo.repoinpeace');
  await expect(page.locator('canvas')).toBeVisible();
  await expect(next(page)).toBeEnabled({ timeout: 10_000 }); // the opening is not replayed: unlocked at once
});

test('real mode (dev server only): while the pull request is being opened, Next, Back, Pause and Exit stay disabled until its result shows', async ({ page }) => {
  test.setTimeout(240_000);
  // A slow fake pull request server: each Bury or Resurrect request answers after 6 s.
  await page.route((u) => u.pathname === '/api/pr' && !u.searchParams.has('open'), async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await new Promise((r) => setTimeout(r, 6000));
    await route.fallback();
  });
  await takeTheTour(page, '/?tour=real');
  await expect(progress(page)).toContainText('2 /', { timeout: 60_000 });
  while ((await stepNow(page)) < 9) {
    await expect(next(page)).toBeEnabled({ timeout: 30_000 });
    await next(page).click();
  }
  // In the Bury step: once the confirmation is pressed, Next is locked until the pull request is recorded.
  await expect(page.getByRole('complementary', { name: 'Selected grave' }).getByText(/Opening pull request|Still working/)).toBeVisible({ timeout: 20_000 });
  await expect(next(page)).toBeDisabled();
  await expect(next(page)).toHaveAttribute('title', 'Wait for the pull request');
  // Local real mode only: Pause and Exit wait for the result too, and Esc does nothing meanwhile.
  await expect(page.getByRole('button', { name: 'Pause' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Exit tour' })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(page.locator('.tour')).toBeVisible();
  await expect(page.getByRole('complementary', { name: 'Selected grave' })).toContainText(/Pull request #\d+/, { timeout: 30_000 });
  await expect(next(page)).toBeEnabled({ timeout: 5_000 });
  await expect(page.getByRole('button', { name: 'Exit tour' })).toBeEnabled();
});

test('five rapid Next presses advance one step at a time, with no errors', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await takeTheTour(page);
  await expect(progress(page)).toContainText('2 /', { timeout: 60_000 });
  await expect(next(page)).toBeEnabled();
  const seen: number[] = [];
  const watch = setInterval(() => void stepNow(page).then((n) => seen.push(n)).catch(() => {}), 20);
  for (let i = 0; i < 5; i++) {
    await next(page).click({ force: true, noWaitAfter: true });
    await page.waitForTimeout(180);
  }
  await page.waitForTimeout(800);
  clearInterval(watch);
  const steps = [...new Set(seen)];
  // Each step at most once, in order, one at a time (no jump of two).
  for (let i = 1; i < steps.length; i++) expect(steps[i]! - steps[i - 1]!).toBe(1);
  expect(await stepNow(page)).toBeGreaterThan(2);
  expect(await stepNow(page)).toBeLessThanOrEqual(7);
  await expect(page.locator('.tour')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Exit during loading leaves cleanly', async ({ page }) => {
  await takeTheTour(page);
  await expect(page.getByRole('main').filter({ hasText: 'RIP/OS' })).toBeVisible();
  await page.getByRole('button', { name: 'Exit tour' }).click();
  await expect(page.locator('main.landing')).toBeVisible();
  await expect(page.locator('.tour')).toHaveCount(0);
  await page.waitForTimeout(3000); // the boot step's actions must not carry on
  await expect(page.locator('main.landing')).toBeVisible();
});
