import { expect, test } from './fixtures';

/**
 * On a slow connection with an empty cache (Playwright starts every test with one), every clip of the tour still plays to its end:
 * the clips download one by one from the landing page on, and a step waits for its clip instead of going on without it.
 * Throttled to 500 kbit/s (slower than DevTools' Slow 4G) once the landing page has loaded.
 */
test('on a slow connection every clip plays to its end, none skipped', async ({ page }) => {
  test.setTimeout(420_000);
  const warnings: string[] = [];
  page.on('console', (m) => m.type() === 'warning' && m.text().includes('Tour narration') && warnings.push(m.text()));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Take the tour' })).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 400, downloadThroughput: (500 * 1024) / 8, uploadThroughput: (500 * 1024) / 8 });
  await page.getByRole('button', { name: 'Take the tour' }).click();
  const heard = new Map<string, number>(); // the furthest each clip got, 0 to 1
  // Until the tour has ended (its band goes): the end clip plays on under the end card.
  await expect(page.locator('.tour')).toBeVisible();
  while ((await page.locator('.tour').count()) > 0) {
    const n = await page.evaluate(() => {
      const d = window.repoInPeace?.getNarration();
      return d === undefined || d.id === null ? null : { id: d.id, at: d.fraction };
    }).catch(() => null);
    if (n !== null && n.at !== null) heard.set(n.id, Math.max(heard.get(n.id) ?? 0, n.at));
    await page.waitForTimeout(200);
  }
  const steps = ['bury', 'cracked', 'end', 'explore', 'idea', 'intro', 'resurrect', 'stones-ancient', 'stones-fresh', 'stones-hot', 'stones-stale'];
  expect([...heard.keys()].sort()).toEqual(steps);
  for (const [id, at] of heard) expect(at, `${id} played to ${(at * 100).toFixed(0)}%`).toBeGreaterThan(0.9);
  expect(warnings).toEqual([]);
});
