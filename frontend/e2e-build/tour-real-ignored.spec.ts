import { expect, test } from '@playwright/test';

/**
 * In the production build `?tour=real` is ignored (guided-tour spec, Req 4.2 revised): the whole tour runs as a preview, and nothing is
 * ever sent to the PR function (no POST to /api/pr). The scene's own reads of the PR function's configuration and open list (GET) are
 * the app's, made on any visit, and are not counted.
 */
test('production build: /?tour=real runs the tour as a preview, with no pull request request', async ({ page }) => {
  test.setTimeout(300_000);
  const posts: string[] = [];
  page.on('request', (r) => {
    if (r.method() !== 'GET' && new URL(r.url()).pathname.startsWith('/api/')) posts.push(`${r.method()} ${r.url()}`);
  });
  await page.goto('/?tour=real');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  const progress = page.locator('.tour-progress');
  await expect(progress).toBeVisible();
  let sawPreview = false;
  // To the end card, letting every step play (the opening move and the digging beat run at their real pace here).
  while (!(await page.locator('.tour-end').isVisible().catch(() => false))) {
    await expect(progress).not.toContainText('real pull requests');
    if (await page.getByText('Preview: no pull request opened').first().isVisible().catch(() => false)) sawPreview = true;
    await page.waitForTimeout(500);
  }
  expect(sawPreview).toBe(true);
  expect(posts).toEqual([]);
});

test('production build: the real-mode text is not in the bundle', async ({ page }) => {
  await page.goto('/');
  const scripts = await page.locator('script[src]').evaluateAll((els) => els.map((e) => (e as HTMLScriptElement).src));
  let text = '';
  for (const src of scripts) text += await (await page.request.get(src)).text();
  // The real mode's own text: its step status and its lock tooltip. (The phrase "real pull requests" alone is also in the kiro clip's
  // narration, which is bundled, so the status's exact text is looked for.)
  expect(text).not.toContain(' · real pull requests');
  expect(text).not.toContain('Wait for the pull request');
});
