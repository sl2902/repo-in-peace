import { expect, test, type Page } from './fixtures';

/**
 * The guided tour and the app around it (guided-tour spec, Req 1.4, 2b and 5.2 revised): while the tour runs, the app's controls
 * that could derail it are not in the page and their shortcuts do nothing; the speaker button stays and controls the night sounds
 * only, never the narration; Mute narration silences the narration; Exit tour returns to the landing page; the end card restores
 * every control.
 */
const progress = (page: Page) => page.locator('.tour-progress');
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name });

async function inTheScene(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await button(page, 'Take the tour').click();
  await expect(progress(page)).toContainText('2 /', { timeout: 60_000 }); // the idea step: in the scene
}

const appControls = (page: Page) => ({
  graveyards: button(page, '← Graveyards'),
  reset: button(page, 'Reset view'),
  help: button(page, 'Show or hide the controls'),
  stats: button(page, /^repo-in-peace/),
  list: button(page, /^List ·/),
  legend: button(page, /^Legend/),
  search: page.getByRole('combobox', { name: 'Search graves by file name or path' }),
});

test('during the tour the app controls are not in the page and their shortcuts do nothing; the speaker and the tour bar stay', async ({ page }) => {
  test.setTimeout(120_000);
  await inTheScene(page);
  for (const [name, control] of Object.entries(appControls(page))) await expect(control, name).toHaveCount(0);
  await expect(button(page, /^Sound (on|off)$/)).toBeVisible();
  for (const name of ['Pause', 'Back', 'Next', 'Mute narration', 'Exit tour']) await expect(button(page, name)).toBeVisible();

  // Pause first, so a shortcut that did act would not be undone by the next step.
  await button(page, 'Pause').click();
  const pose = await page.evaluate(() => window.repoInPeace!.getPose());
  for (const key of ['Home', 'KeyR', 'Shift+Slash', 'Slash', 'Meta+KeyK', 'Control+KeyK']) await page.keyboard.press(key);
  await page.waitForTimeout(1200); // a reset flight would have moved the camera by now
  // Unmoved (a reset flies to the overview, tens of units away; damping leaves rounding noise only).
  const now = await page.evaluate(() => window.repoInPeace!.getPose());
  const moved = Math.hypot(now.position.x - pose.position.x, now.position.y - pose.position.y, now.position.z - pose.position.z);
  expect(moved).toBeLessThan(0.01);
  await expect(page.locator('#controls-help')).toHaveCount(0);
  await expect(page.getByRole('combobox')).toHaveCount(0);
  await expect(progress(page)).toContainText('paused');
});

test('the speaker button and M control the night sounds only; Mute narration silences the narration', async ({ page }) => {
  test.setTimeout(120_000);
  await inTheScene(page);
  const narration = () => page.evaluate(() => window.repoInPeace!.getNarration());
  await expect.poll(async () => (await narration()).playing, { timeout: 10_000 }).toBe(true);
  for (const flip of [() => button(page, /^Sound (on|off)$/).click(), () => page.keyboard.press('KeyM')]) {
    await flip();
    expect(await narration()).toMatchObject({ muted: false, playing: true });
  }
  await button(page, 'Mute narration').click();
  expect((await narration()).muted).toBe(true);
  await expect(page.locator('.tour-caption')).not.toBeEmpty(); // the captions go on
  await button(page, 'Unmute narration').click();
  expect((await narration()).muted).toBe(false);
  expect((await narration()).failed).toEqual([]);
});

test('Exit tour returns to the landing page, with the narration stopped and the controls back in the app', async ({ page }) => {
  test.setTimeout(120_000);
  await inTheScene(page);
  await button(page, 'Exit tour').click();
  await expect(page.locator('main.landing')).toBeVisible();
  expect(new URL(page.url()).search).toBe('');
  await expect(page.locator('.tour')).toHaveCount(0);
  await button(page, 'Enter the graveyard').click();
  await page.getByRole('button', { name: /repo-in-peace/ }).click();
  await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
  for (const [name, control] of Object.entries(appControls(page))) await expect(control, name).toBeVisible();
});

test('Esc exits to the landing page too', async ({ page }) => {
  test.setTimeout(120_000);
  await inTheScene(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('main.landing')).toBeVisible();
});

test('at the end card every control is back; Enter the graveyard stays in the scene', async ({ page }) => {
  test.setTimeout(180_000);
  await inTheScene(page);
  while (!(await progress(page).textContent())?.startsWith('11 /')) await button(page, 'Next').click();
  await expect(page.locator('.tour-end')).toBeVisible({ timeout: 60_000 });
  for (const [name, control] of Object.entries(appControls(page))) await expect(control, name).toBeVisible();
  await button(page, 'Enter the graveyard').click();
  await expect(page.locator('.tour-end')).toHaveCount(0);
  await expect(page.locator('main.landing')).toHaveCount(0);
  await expect(appControls(page).reset).toBeVisible();
});
