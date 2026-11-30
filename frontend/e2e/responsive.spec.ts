import { expect, test, type Page } from './fixtures';
import { layoutProblems, type LayoutProblem } from './support/layout-check';

/**
 * The whole app at the supported sizes, and live on resize (responsive request): no overlaps between panels, bars, the search box and
 * the tour's band and controls; no text overflowing its box; no wrapped button labels; nothing off-screen. Screenshots of each size go
 * to test-results/screenshots/. The panel rule takes two frames after a change, so each check waits for the layout to settle.
 */
const SIZES = [
  [900, 600],
  [1024, 768],
  [1280, 720],
  [1440, 900],
  [1920, 1080],
] as const;
const MAKE_BRAND = 'frontend/scripts/make-brand.mjs';

const settled = async (page: Page, what: string): Promise<void> => {
  let last: LayoutProblem[] = [];
  await expect
    .poll(async () => (last = await layoutProblems(page)).length, { timeout: 5_000 })
    .toBe(0)
    .catch(() => {
      throw new Error(`${what}: ${JSON.stringify(last)}`);
    });
};
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/screenshots/responsive-${name}.png` });
const inScene = async (page: Page): Promise<void> => {
  await page.goto('/?graveyard=demo.repoinpeace');
  await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
};

for (const [w, h] of SIZES) {
  test(`${w} × ${h}: landing, boot screen, graveyard with every panel, and the tour lay out cleanly`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width: w, height: h });
    await page.goto('/');
    await settled(page, 'landing');
    await shot(page, `${w}x${h}-landing`);
    await page.goto('/?boot');
    await page.keyboard.press('Space'); // the typing shows all
    await expect(page.locator('[aria-label="Demo graveyards"]')).toBeVisible();
    await settled(page, 'boot');
    await shot(page, `${w}x${h}-boot`);

    await inScene(page);
    await settled(page, 'scene');
    for (const id of ['stats', 'legend', 'list'] as const) {
      await page.evaluate((p) => window.repoInPeace!.setPanelOpen(p, true), id);
      await settled(page, `scene with ${id} opened`);
    }
    await page.evaluate((p) => window.repoInPeace!.select({ kind: 'file', path: p }), MAKE_BRAND);
    await expect(page.locator('.detail')).toBeVisible();
    await settled(page, 'scene with the details');
    await page.getByRole('button', { name: 'Show or hide the controls' }).click();
    await settled(page, 'scene with the controls help');
    await shot(page, `${w}x${h}-scene`);

    await page.goto('/');
    await page.getByRole('button', { name: 'Take the tour' }).click();
    await expect(page.locator('.tour-progress')).toContainText('3 /', { timeout: 90_000 }); // a stones step: the legend is open
    await page.getByRole('button', { name: 'Pause' }).click();
    await settled(page, 'tour');
    const band = (await page.locator('.tour-band').boundingBox())!;
    expect(band.width).toBeGreaterThanOrEqual(Math.min(420, w - 32) - 1);
    expect(band.width).toBeLessThanOrEqual(Math.min(0.6 * w, 720) + 1 + (0.6 * w < 420 ? 420 - 0.6 * w : 0));
    await shot(page, `${w}x${h}-tour`);
  });
}

test('resize wide to narrow and back: panels open, then mid-tour; nothing overlaps, and the selected stone stays on screen', async ({ page }) => {
  test.setTimeout(240_000);
  const order = [[1920, 1080], [1440, 900], [1024, 768], [900, 600], [1280, 720], [1920, 1080]] as const;
  await page.setViewportSize({ width: 1920, height: 1080 });
  await inScene(page);
  for (const id of ['stats', 'legend', 'list'] as const) await page.evaluate((p) => window.repoInPeace!.setPanelOpen(p, true), id);
  await page.evaluate((p) => window.repoInPeace!.flyTo(p), MAKE_BRAND);
  await page.waitForTimeout(1300);
  await page.evaluate((p) => window.repoInPeace!.select({ kind: 'file', path: p }), MAKE_BRAND);
  for (const [w, h] of order) {
    await page.setViewportSize({ width: w, height: h });
    await settled(page, `graveyard at ${w} × ${h}`);
    const at = await page.evaluate((p) => window.repoInPeace!.getScreenPoint(p), MAKE_BRAND);
    expect(at, `the selected stone at ${w} × ${h}`).not.toBeNull();
    expect(at!.x).toBeGreaterThan(0);
    expect(at!.x).toBeLessThan(w);
    expect(at!.y).toBeGreaterThan(0);
    expect(at!.y).toBeLessThan(h);
  }

  await page.goto('/');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await expect(page.locator('.tour-progress')).toContainText('3 /', { timeout: 90_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
  for (const [w, h] of order) {
    await page.setViewportSize({ width: w, height: h });
    await settled(page, `tour at ${w} × ${h}`);
  }
});

test('below 900 × 600 a small note says the window is small, and goes when it grows', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 560 });
  await page.goto('/');
  await expect(page.getByText('Best on a larger window.')).toBeVisible();
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(page.getByText('Best on a larger window.')).toHaveCount(0);
});
