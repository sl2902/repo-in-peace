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

// ---- When the user moves the camera ----

async function buryFromOverview(page: Page, path: string, holdMs = 0): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/?graveyard=demo.repoinpeace');
  await page.waitForFunction(() => window.repoInPeace !== undefined, undefined, { timeout: 60_000 });
  await page.waitForTimeout(400);
  if (holdMs > 0) {
    await page.route('**/api/pr', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await new Promise((r) => setTimeout(r, holdMs));
      await route.fallback().catch(() => {});
    });
  }
  await page.evaluate((p) => window.repoInPeace!.select({ kind: 'file', path: p }), path);
  await panel(page).getByRole('button', { name: 'Bury' }).click();
  await panel(page).getByRole('button', { name: 'Open pull request' }).click();
}
const staked = (page: Page, path: string) =>
  expect.poll(async () => ((await page.evaluate((p) => window.repoInPeace!.getOverrideFrame(p), path)) as { stake?: number } | null)?.stake ?? 0, { timeout: 15_000, intervals: [20] }).toBe(1);
const pose = (page: Page) => page.evaluate(() => window.repoInPeace!.getPose());
const apart = (a: { position: { x: number; y: number; z: number } }, b: typeof a) => Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z);

test('no result shot when the user moved the camera (a scroll) after confirming', async ({ page }) => {
  const path = 'frontend/scripts/make-cursors.mjs';
  await buryFromOverview(page, path, 1500);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, -200); // while he digs
  await page.waitForTimeout(400);
  const after = await pose(page);
  await staked(page, path);
  await page.waitForTimeout(1600);
  expect(apart(await pose(page), after), 'the camera stayed where the user left it').toBeLessThan(0.05);
});

test('a fly key during the result shot ends it at once, short of where it was going', async ({ page }) => {
  const path = 'frontend/scripts/make-brand.mjs';
  // Where the shot lands when nothing interrupts it.
  await buryFromOverview(page, path);
  await staked(page, path);
  await page.waitForTimeout(1600);
  const landing = await pose(page);
  // The same again, with a key pressed a moment into the shot.
  await buryFromOverview(page, path);
  const start = await pose(page);
  await staked(page, path);
  await expect.poll(async () => apart(await pose(page), start), { timeout: 2000, intervals: [20] }).toBeGreaterThan(0.2); // it has begun
  await page.keyboard.down('KeyS');
  await page.waitForTimeout(150);
  await page.keyboard.up('KeyS');
  await page.waitForTimeout(1500);
  const end = await pose(page);
  expect(apart(end, landing), 'the shot did not carry on to its landing').toBeGreaterThan(0.5);
  await page.waitForTimeout(300);
  expect(apart(await pose(page), end), 'and nothing moves the camera afterwards').toBeLessThan(0.05);
});

test('plain clicks during the dig (on the grave itself, then on empty space) still get the result shot; selecting another grave skips it', async ({ page }) => {
  for (const [label, act, expectShot] of [
    ['a plain click on the grave', async (p: Page, path: string) => {
      // A point of its box that picking gives to it (from the overview, a nearer stone covers its middle): its top edge, tried
      // left to right, checked by hovering first.
      const m = buildSceneModel(load('demo.repoinpeace'));
      const s = m.stones[m.lookup.get(path)!.index]!.layout;
      const tries: Array<{ x: number; y: number }> = [];
      for (const h of [0.95, 0.85, 0.75]) {
        for (const dx of [-0.5, -0.25, 0, 0.25, 0.5]) {
          const pt = await p.evaluate(([x, y, z]) => window.repoInPeace!.projectPoint(x!, y!, z!), [s.x + dx, s.height * h, s.z]);
          if (pt) tries.push(pt);
        }
      }
      for (const t of tries) {
        await p.mouse.move(t.x, t.y);
        await p.waitForTimeout(80);
        if ((await p.locator('.hover-label .hover-name').textContent().catch(() => null)) === 'make-brand.mjs') {
          await p.mouse.down();
          await p.mouse.up();
          expect(await p.evaluate(() => window.repoInPeace!.getSelection())).toEqual({ kind: 'file', path });
          return;
        }
      }
      throw new Error('no point of the grave could be clicked');
    }, true],
    ['a plain click on empty space', async (p: Page) => {
      await p.mouse.move(640, 90);
      await p.mouse.down();
      await p.mouse.move(642, 91); // under the click distance
      await p.mouse.up();
    }, true],
    ['selecting another grave', async (p: Page) => {
      await p.evaluate(() => window.repoInPeace!.select({ kind: 'file', path: 'frontend/src/App.tsx' }));
    }, false],
  ] as const) {
    const path = 'frontend/scripts/make-brand.mjs';
    await buryFromOverview(page, path, 1500);
    await page.waitForTimeout(500);
    await act(page, path);
    const after = await pose(page);
    await staked(page, path);
    await page.waitForTimeout(1600);
    const moved = apart(await pose(page), after);
    if (expectShot) expect(moved, `${label}: the result shot played`).toBeGreaterThan(0.5);
    else expect(moved, `${label}: no result shot`).toBeLessThan(0.05);
  }
});
