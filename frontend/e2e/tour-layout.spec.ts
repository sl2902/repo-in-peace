import { readFileSync } from 'node:fs';
import { captionChunks } from '../src/tour/captions';
import { expect, test, type Page } from './fixtures';

/**
 * The guided tour's caption band (guided-tour spec, revisions): at most about 60% of the width, centred and raised, it covers no
 * button of the app or of the tour, every piece of every caption fits in it on two lines at most, and the scene stops above it.
 */
type Box = { x: number; y: number; width: number; height: number };
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

async function startTour(page: Page): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Take the tour' }).click();
  // In the scene: the idea step (2), with the app's panels and buttons on screen.
  await expect(page.locator('.tour-progress')).toContainText('2 /', { timeout: 60_000 });
  await page.getByRole('button', { name: 'Pause' }).click();
}

for (const size of [{ width: 1280, height: 720 }, { width: 1920, height: 1080 }]) {
  test(`${size.width} × ${size.height}: the caption band covers no button and no open panel, every caption fits it, and the scene stops above it`, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(size);
    await startTour(page);
    const band = (await page.locator('.tour-band').boundingBox())!;
    expect(band.width).toBeLessThanOrEqual(size.width * 0.6 + 1);
    expect(Math.abs(band.x + band.width / 2 - size.width / 2)).toBeLessThan(2); // centred
    expect(band.y + band.height).toBeLessThan(size.height - 20); // raised off the bottom edge

    const buttons = await page.locator('button:visible').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim(), box: { x: r.x, y: r.y, width: r.width, height: r.height } };
      }),
    );
    // During the tour the app's own buttons are gone (tour.spec.ts); the speaker and the tour bar remain.
    expect(buttons.map((b) => b.name)).toEqual(expect.arrayContaining(['Sound on', 'Resume tour', 'Back', 'Next', 'Mute narration', 'Exit tour']));
    const covered = buttons.filter((b) => b.box.width > 0 && overlap(band, b.box)).map((b) => b.name);
    expect(covered).toEqual([]);

    // Nor any open panel: the list and the legend, then the stats, then a grave's details (each panel as the tour opens them).
    const panelBoxes = async (): Promise<Array<{ name: string; box: Box }>> =>
      page.locator('.list.list-open, .legend, .stats, .detail').evaluateAll((els) =>
        els.map((el) => {
          const r = el.getBoundingClientRect();
          return { name: el.className, box: { x: r.x, y: r.y, width: r.width, height: r.height } };
        }),
      );
    const panelsOver = async (): Promise<string[]> => (await panelBoxes()).filter((p) => p.box.height > 0 && overlap(band, p.box)).map((p) => p.name);
    await page.evaluate(() => window.repoInPeace!.setPanelOpen('legend', true));
    await page.evaluate(() => window.repoInPeace!.setPanelOpen('list', true));
    await page.waitForTimeout(300);
    expect(await panelsOver()).toEqual([]);
    await page.evaluate(() => window.repoInPeace!.setPanelOpen('stats', true));
    await page.waitForTimeout(300);
    expect(await panelsOver()).toEqual([]);
    // The details, measured on both sides (which side it takes depends on where the grave is on screen, so both are forced).
    await page.evaluate(() => window.repoInPeace!.select({ kind: 'file', path: 'frontend/scripts/make-brand.mjs' }));
    await expect(page.locator('.detail')).toBeVisible();
    for (const side of ['left', 'right'] as const) {
      await page.evaluate((s) => {
        const d = document.querySelector('.detail')!;
        d.classList.remove('detail-left', 'detail-right');
        d.classList.add(`detail-${s}`);
      }, side);
      expect(await panelsOver(), `details on the ${side}`).toEqual([]);
    }

    // The tour's controls sit centred, directly below the band.
    const controls = (await page.locator('.tour-controls').boundingBox())!;
    expect(controls.y).toBeGreaterThanOrEqual(band.y + band.height);
    expect(controls.y - (band.y + band.height)).toBeLessThan(16);
    expect(Math.abs(controls.x + controls.width / 2 - size.width / 2)).toBeLessThan(2);

    // The scene ends above the band.
    const scene = (await page.locator('.scene').boundingBox())!;
    expect(scene.y + scene.height).toBeLessThanOrEqual(band.y + 1);

    // Every piece of every caption, put in the band: two lines at most, nothing cut off.
    const narration = JSON.parse(readFileSync(new URL('../src/tour/narration.json', import.meta.url), 'utf8')) as { steps: Array<{ text: string; caption?: string; tour?: boolean }> };
    const pieces = narration.steps.filter((n) => n.tour !== false).flatMap((n) => captionChunks(n.caption ?? n.text));
    const tooBig = await page.locator('.tour-caption').evaluate((el, texts) => {
      const lineHeight = Number.parseFloat(getComputedStyle(el).lineHeight);
      const range = document.createRange();
      const out: string[] = [];
      for (const text of texts) {
        el.textContent = text;
        range.selectNodeContents(el);
        const lines = Math.round(range.getBoundingClientRect().height / lineHeight);
        if (lines > 2 || el.scrollHeight > el.clientHeight + 1) out.push(`${lines} lines: ${text}`);
      }
      return out;
    }, pieces);
    expect(tooBig).toEqual([]);
    await page.screenshot({ path: `test-results/screenshots/tour-band-${size.width}x${size.height}.png` });
  });
}
