import { OPEN_PRS, expect, test, type Page } from './fixtures';

/**
 * The tour's preview Bury and Resurrect vanish when it ends (guided-tour spec, Req 4.0): a grave stays changed only when a real pull
 * request was opened. Checked on what the scene draws (`getPrDrawn`), not only on the session's records: the bug was a scene that kept
 * drawing the mound and the risen stone after the records were gone. The dev server's pull requests are fake (RIP_FAKE_PRS=1).
 */
const BRAND = 'frontend/scripts/make-brand.mjs';
const GHOST = 'frontend/src/ui/useGraveyardLoad.ts';
const progress = (page: Page) => page.locator('.tour-progress');
const stepNow = async (page: Page): Promise<number> => Number(((await progress(page).textContent()) ?? '0').split(' ')[0]);
const panel = (page: Page) => page.getByRole('complementary', { name: 'Selected grave' });
const drawn = (page: Page) => page.evaluate(() => window.repoInPeace!.getPrDrawn());

async function startTour(page: Page, address = '/'): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(address);
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await expect(progress(page)).toContainText('2 /', { timeout: 60_000 });
}
/** Next through the tour up to step `last` (1-based), letting the Bury (9) and Resurrect (10) steps play out. */
async function runTo(page: Page, last: number): Promise<void> {
  for (;;) {
    const s = await stepNow(page);
    if (s >= last) return;
    if (s === 9 || s === 10) await page.waitForFunction((n) => !document.querySelector('.tour-progress')?.textContent?.startsWith(`${n} /`), s, { timeout: 90_000 });
    else await page.getByRole('button', { name: 'Next' }).click();
  }
}
/** The end card's Enter the graveyard, then the tour gone from the page (its clean-up runs as it unmounts). */
async function enterGraveyard(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Enter the graveyard' }).click();
  await expect(page.locator('.tour, .tour-end')).toHaveCount(0);
}
/** The graves as the data file says: the cracked stone with Bury, the ghost with Resurrect, and nothing drawn changed. */
async function expectSnapshotState(page: Page): Promise<void> {
  await expect.poll(() => drawn(page), { timeout: 5_000 }).toEqual({ stones: [], ghosts: [], risen: [], stakes: 0 });
  expect(await page.evaluate(() => window.repoInPeace!.getPullRequests())).toEqual({});
  await page.evaluate((p) => window.repoInPeace!.select({ kind: 'file', path: p }), BRAND);
  await expect(panel(page).getByRole('button', { name: 'Bury' })).toBeVisible();
  await page.evaluate((p) => window.repoInPeace!.select({ kind: 'ghost', path: p }), GHOST);
  await expect(panel(page).getByRole('button', { name: 'Resurrect' })).toBeVisible();
}

test('preview: after the end card and Enter the graveyard, the graves are as the data says', async ({ page }) => {
  test.setTimeout(240_000);
  await startTour(page);
  await runTo(page, 11);
  await expect(page.locator('.tour-end')).toBeVisible({ timeout: 60_000 });
  await enterGraveyard(page);
  await expectSnapshotState(page);
  // And in the graveyard chosen afresh from the boot screen.
  await page.getByRole('button', { name: '← Graveyards' }).click();
  await page.getByRole('button', { name: /repo-in-peace/ }).click();
  await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
  await expectSnapshotState(page);
});

test('preview: Exit tour after the Bury step, then into the graveyard: the stone stands', async ({ page }) => {
  test.setTimeout(240_000);
  await startTour(page);
  await runTo(page, 10); // the Bury has played; now in the Resurrect step
  expect((await drawn(page)).stones).toEqual([BRAND]);
  await page.getByRole('button', { name: 'Exit tour' }).click();
  await expect(page.locator('main.landing')).toBeVisible();
  await enterGraveyard(page);
  await page.getByRole('button', { name: /repo-in-peace/ }).click();
  await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
  await expectSnapshotState(page);
});

test('preview: Replay tour starts its Bury step from the standing stone', async ({ page }) => {
  test.setTimeout(300_000);
  await startTour(page);
  await runTo(page, 11);
  await expect(page.locator('.tour-end')).toBeVisible({ timeout: 60_000 });
  await page.getByRole('button', { name: 'Replay tour' }).click();
  await expect(progress(page)).toContainText('2 /', { timeout: 90_000 });
  await runTo(page, 9);
  // At the start of the replay's Bury step: the stone stands, no stake.
  await expect.poll(() => drawn(page), { timeout: 3_000 }).toMatchObject({ stones: [], risen: [], stakes: 0 });
});

test('the visitor\'s own open Bury pull requests are still shown after the tour; Back over the tour\'s Bury puts its stone back', async ({ page }) => {
  test.setTimeout(240_000);
  // The visitor buried two files earlier (their pull requests are open): make-cursors.mjs, which the tour never uses, and make-brand.mjs,
  // which the tour shows standing (snapshot state) and buries in preview.
  await page.unroute(OPEN_PRS);
  await page.route(OPEN_PRS, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ open: [{ action: 'bury', path: 'frontend/scripts/make-cursors.mjs', number: 7, url: '/api/fake-pr/7' }, { action: 'bury', path: BRAND, number: 8, url: '/api/fake-pr/8' }] }),
    }),
  );
  await startTour(page);
  await expect.poll(async () => (await drawn(page)).stones, { timeout: 10_000 }).toEqual(['frontend/scripts/make-cursors.mjs']);
  await runTo(page, 10);
  expect((await drawn(page)).stones).toEqual([BRAND, 'frontend/scripts/make-cursors.mjs']);
  await page.getByRole('button', { name: 'Back' }).click(); // the Bury step's start: make-brand stands again
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(async () => (await drawn(page)).stones, { timeout: 5_000 }).toEqual(['frontend/scripts/make-cursors.mjs']);
  await page.getByRole('button', { name: 'Resume tour' }).click();
  await runTo(page, 11);
  await expect(page.locator('.tour-end')).toBeVisible({ timeout: 60_000 });
  await enterGraveyard(page);
  // After the tour: both of the visitor's pull requests show (#8 on make-brand is the live one again), and no preview.
  const prs = await page.evaluate(() => window.repoInPeace!.getPullRequests());
  expect(prs).toMatchObject({ 'file:frontend/scripts/make-cursors.mjs': { number: 7 }, [`file:${BRAND}`]: { number: 8 } });
  expect(Object.values(prs).some((p) => (p as { preview?: boolean }).preview)).toBe(false);
  // The visitor's two stakes, the ghost floating again (no risen stone): waited for as a whole, since make-brand stays buried either way.
  await expect.poll(() => drawn(page), { timeout: 5_000 }).toEqual({ stones: [BRAND, 'frontend/scripts/make-cursors.mjs'], ghosts: [], risen: [], stakes: 2 });
});

test('real mode (fake pull requests): after the tour the real Bury and Resurrect stay', async ({ page }) => {
  test.setTimeout(300_000);
  await startTour(page, '/?tour=real');
  await runTo(page, 11);
  await expect(page.locator('.tour-end')).toBeVisible({ timeout: 90_000 });
  await enterGraveyard(page);
  const prs = await page.evaluate(() => window.repoInPeace!.getPullRequests());
  expect(prs[`file:${BRAND}`]).toMatchObject({ action: 'bury' });
  expect(prs[`file:${BRAND}`]).not.toHaveProperty('preview');
  await expect.poll(async () => (await drawn(page)).stones, { timeout: 5_000 }).toEqual([BRAND]);
  expect((await drawn(page)).risen).toEqual([GHOST]);
});
