import { expect, test } from './fixtures';

/**
 * Brave's default autoplay policy (a user gesture for each sound) once silenced some clips of the tour: each step started an <audio>
 * whose play() stayed pending. The narration now plays through Web Audio started in the Take the tour click (tour/audio.ts). Under that
 * policy every clip must sound, with no warning.
 */
test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=document-user-activation-required'] } });

test('under a click-per-sound autoplay policy (Brave), every clip of the tour plays', async ({ page }) => {
  test.setTimeout(240_000);
  const warnings: string[] = [];
  page.on('console', (m) => m.type() === 'warning' && m.text().includes('Tour narration') && warnings.push(m.text()));
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  const heard = new Set<string>();
  while (!(await page.locator('.tour-end').isVisible().catch(() => false))) {
    const n = await page.evaluate(() => window.repoInPeace?.getNarration()).catch(() => undefined);
    if (n?.playing && n.id !== null) heard.add(n.id);
    await page.waitForTimeout(150);
  }
  expect([...heard].sort()).toEqual(['bury', 'cracked', 'end', 'explore', 'idea', 'intro', 'resurrect', 'stones-ancient', 'stones-fresh', 'stones-hot', 'stones-stale']);
  expect(warnings).toEqual([]);
});
