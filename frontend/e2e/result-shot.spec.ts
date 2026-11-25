import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Graveyard } from '@shared/graveyard-schema';
import { blockersOf, plaqueFaceOf, resultFaceOf, sceneOccluders } from '../src/model/clear-view';
import { PLATE_H, PLATE_W, STAKE_H, stakeSpot, type GraveOverride } from '../src/model/pr-scene';
import { buildSceneModel } from '../src/model/scene-model';
import { expect, test, type Page } from './fixtures';

/**
 * The result shot (scene/ResultShot.tsx): after a Bury or a Resurrect, the camera eases to a view where the mound or new stone and the
 * "PR #N" plaque are in sight. Checked from the real camera once it has landed, at 1280 × 720: the plaque's box is on the screen, at
 * least 20 px tall, not under a panel, and every stone, fence or sign in front of the result has faded.
 */
const load = (name: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`../public/graveyards/${name}.graveyard.json`, import.meta.url)), 'utf8')) as Graveyard;
const panel = (page: Page) => page.getByRole('complementary', { name: 'Selected grave' });

const cases: Array<{ demo: string; kind: 'file' | 'ghost'; path: string }> = [
  { demo: 'demo.repoinpeace', kind: 'file', path: 'frontend/scripts/make-brand.mjs' },
  { demo: 'demo.repoinpeace', kind: 'file', path: 'frontend/scripts/make-cursors.mjs' },
  { demo: 'demo.repoinpeace', kind: 'ghost', path: 'frontend/src/model/panel-layout.ts' },
  { demo: 'demo.repoinpeace', kind: 'ghost', path: 'frontend/src/ui/useGraveyardLoad.ts' },
  { demo: 'demo.oikosledger', kind: 'file', path: 'app/components/dashboard/DashboardClient.tsx' },
  { demo: 'demo.oikosledger', kind: 'file', path: 'app/components/voice/index.ts' },
  { demo: 'demo.spatialql', kind: 'file', path: 'src/assets.ts' },
  { demo: 'demo.spatialql', kind: 'ghost', path: 'src/surface-placement.ts' },
  { demo: 'demo.spatialql', kind: 'ghost', path: 'src/data/surface-placement.test.ts' },
];

for (const reduced of [false, true]) {
  for (const c of reduced ? cases.slice(0, 1).concat(cases.slice(7, 8)) : cases) {
    test(`${reduced ? 'reduced motion: ' : ''}${c.demo}: after ${c.kind === 'file' ? 'Bury' : 'Resurrect'} on ${c.path}, the result shot shows the plaque clearly`, async ({ page }) => {
      if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
      const model = buildSceneModel(load(c.demo));
      const at = model.lookup.get(c.path)!;
      const o: GraveOverride = { kind: c.kind === 'file' ? 'buried' : 'risen', path: c.path, index: at.index, number: 1, startedAt: 0 };

      await page.setViewportSize({ width: 1280, height: 720 });
      await page.goto(`/?graveyard=${c.demo}`);
      await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
      await page.waitForTimeout(400);
      // As a visitor would: from the overview, select the grave and act on it (the camera is wherever it was).
      await page.evaluate(([k, p]) => window.repoInPeace!.select({ kind: k as 'file' | 'ghost', path: p! }), [c.kind, c.path]);
      await panel(page).getByRole('button', { name: c.kind === 'file' ? 'Bury' : 'Resurrect' }).click();
      const before = await page.evaluate(() => window.repoInPeace!.getPose());
      await panel(page).getByRole('button', { name: 'Open pull request' }).click();
      await expect.poll(async () => {
        const f = (await page.evaluate((p) => window.repoInPeace!.getOverrideFrame(p), c.path)) as { kind: string; stake?: number; solid?: number } | null;
        return f === null ? 0 : f.kind === 'buried' ? (f.stake ?? 0) : (f.solid ?? 0);
      }, { timeout: 15_000 }).toBe(1);
      // The flight (1 s), then the fade (a few frames).
      await page.waitForTimeout(reduced ? 600 : 1800);
      const pose = await page.evaluate(() => window.repoInPeace!.getPose());
      expect(Math.hypot(pose.position.x - before.position.x, pose.position.z - before.position.z), 'the camera moved to the result').toBeGreaterThan(0.5);

      // The plaque's box on the screen.
      const foot = stakeSpot(o, model);
      const corners: Array<[number, number, number]> = [];
      for (const dx of [-PLATE_W / 2, PLATE_W / 2]) for (const y of [STAKE_H - PLATE_H, STAKE_H]) corners.push([foot.x + dx, y, foot.z + 0.06]);
      const pts = await page.evaluate((cs) => cs.map(([x, y, z]) => window.repoInPeace!.projectPoint(x, y, z)), corners);
      expect(pts.every((p) => p !== null), 'plaque in front of the camera').toBe(true);
      const xs = pts.map((p) => p!.x);
      const ys = pts.map((p) => p!.y);
      const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      expect(box.y1 - box.y0, 'plaque at least 20 px tall').toBeGreaterThanOrEqual(20);
      expect(box.x0 >= 0 && box.x1 <= 1280 && box.y0 >= 0 && box.y1 <= 720, `plaque on the screen ${JSON.stringify(box)}`).toBe(true);
      // Not under a panel.
      const panels = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('aside, .legend, .stats, .list-view, .controls, .search')].filter((el) => el.offsetParent !== null).map((el) => {
          const r = el.getBoundingClientRect();
          return { what: el.getAttribute('aria-label') ?? el.className, x0: r.left, x1: r.right, y0: r.top, y1: r.bottom };
        }),
      );
      for (const p of panels) {
        const over = p.x0 < box.x1 && box.x0 < p.x1 && p.y0 < box.y1 && box.y0 < p.y1;
        expect(over, `the plaque is under ${p.what}`).toBe(false);
      }
      // Nothing showing in front of the mound or new stone, or of the plaque.
      const occluders = sceneOccluders(model);
      const blockers = [...blockersOf(pose.position, plaqueFaceOf(o, model), occluders), ...blockersOf(pose.position, resultFaceOf(o, model), occluders)];
      if (blockers.length > 0) {
        const fades = await page.evaluate(() => ({ ...window.repoInPeace!.getObstructionFade(), signs: window.repoInPeace!.getSignFade() }));
        const showing = blockers.filter((b) => ((b.kind === 'stone' ? fades.stones : b.kind === 'fence' ? fades.fences : fades.signs)[b.id] ?? 1) > 0.05);
        expect(showing.map((b) => `${b.kind} ${b.id}`)).toEqual([]);
      }
    });
  }
}
