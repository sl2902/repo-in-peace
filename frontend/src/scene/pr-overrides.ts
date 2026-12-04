import { buryFrame, overridesOf, riseFrame, type BuryFrame, type GraveOverride, type RiseFrame } from '../model/pr-scene';
import type { SceneModel } from '../model/scene-model';
import { getPrSession, type PrSession } from '../store/pr-store';
import { isReducedMotion } from './animation-clock';
import { getDiggerVersion, withDiggers } from './gravedigger-state';

/**
 * The session's pull requests as scene overrides, for the meshes to read each frame (bury-and-resurrect Req 10). Worked out again
 * only when the session or the scene changes, so a frame with no pull request costs one comparison.
 */
let cached: { model: SceneModel; prs: PrSession['prs']; diggers: number; overrides: GraveOverride[] } | null = null;

export function currentOverrides(model: SceneModel): GraveOverride[] {
  const { prs } = getPrSession();
  const diggers = getDiggerVersion();
  if (cached === null || cached.model !== model || cached.prs !== prs || cached.diggers !== diggers) {
    // A new scene draws nothing changed yet: the debug record starts empty (each part fills it as it changes a grave).
    if (cached !== null && cached.model !== model) {
      prDrawnDebug.stones = new Set();
      prDrawnDebug.ghosts = new Set();
      prDrawnDebug.risen = new Set();
      prDrawnDebug.markers = new Set();
    }
    cached = { model, prs, diggers, overrides: withDiggers(overridesOf(model, prs)) };
    // The debug frames of graves with no pull request now are dropped, so getOverrideFrame says null for them.
    const live = new Set(cached.overrides.map((o) => o.path));
    for (const path of [...prSceneDebug.frames.keys()]) if (!live.has(path)) prSceneDebug.frames.delete(path);
  }
  return cached.overrides;
}

export type OverrideFrame = ({ kind: 'buried' } & BuryFrame) | ({ kind: 'risen' } & RiseFrame);

/**
 * What each scene part draws changed now, by path (for the dev API): a sunk stone, a ghost gone, a risen stone, a stake slot. Each part
 * rewrites its own set when it changes something, so a grave put back is gone from it.
 */
export const prDrawnDebug: { stones: Set<string>; ghosts: Set<string>; risen: Set<string>; markers: Set<number> } = { stones: new Set(), ghosts: new Set(), risen: new Set(), markers: new Set() };

/** Each override's frame now, by path: written by the meshes as they draw, read by the dev API for the browser tests. */
export const prSceneDebug: { frames: Map<string, OverrideFrame> } = { frames: new Map() };

export function frameOf(o: GraveOverride, nowMs: number = performance.now()): OverrideFrame {
  const reduced = isReducedMotion();
  const frame: OverrideFrame = o.kind === 'buried' ? { kind: 'buried', ...buryFrame(o.startedAt, nowMs, reduced, o.stakeAt) } : { kind: 'risen', ...riseFrame(o.startedAt, nowMs, reduced) };
  prSceneDebug.frames.set(o.path, frame);
  return frame;
}
