import { expect, test } from './fixtures';

/** The tour's narration is fetched only for the tour: a normal visit (landing, boot, digging, a scene) makes no request to /tour/. */
test('a normal visit makes no request to /tour/; Take the tour does', async ({ page }) => {
  test.setTimeout(120_000);
  const tour: string[] = [];
  page.on('request', (r) => new URL(r.url()).pathname.startsWith('/tour/') && tour.push(new URL(r.url()).pathname));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.waitForTimeout(1500);
  await page.getByRole('button', { name: 'Enter the graveyard' }).click();
  await page.getByRole('button', { name: /repo-in-peace/ }).click();
  await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
  await page.waitForTimeout(3000);
  await page.goto('/?graveyard=demo.spatialql');
  await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
  await page.waitForTimeout(2000);
  expect(tour).toEqual([]);

  // The tour itself does fetch them.
  await page.goto('/');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  await expect.poll(() => tour.filter((p) => p.endsWith('.mp3')).length, { timeout: 30_000 }).toBeGreaterThan(0);
});

test('a ?tour address preloads the clips on the landing page', async ({ page }) => {
  const tour: string[] = [];
  page.on('request', (r) => new URL(r.url()).pathname.startsWith('/tour/') && tour.push(new URL(r.url()).pathname));
  await page.goto('/?tour=real');
  await expect.poll(() => tour.length, { timeout: 15_000 }).toBeGreaterThan(0);
});
