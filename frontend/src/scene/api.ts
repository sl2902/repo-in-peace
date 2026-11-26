import { flyToPose, type CameraPose, type FlyTarget } from '../model/camera-pose';
import type { ScreenBox } from '../model/panel-placement';
import { clearSelection } from '../store/selection-store';
import { setFlownTo } from './focus';

/**
 * `flyTo`, the way later specs (the list view, search) move the camera to a file or ghost, and `resetView`, which
 * flies back to the starting overview.
 *
 * The scene registers itself here when it is on the screen, saying which paths it can fly to and how to start a
 * flight. Before that, after it goes away, and for a path that is not a file or a ghost, `flyTo` does nothing and
 * says so by returning `false`.
 */

export interface SceneRegistration {
  /** Every stone and ghost of the scene by path. */
  targets: ReadonlyMap<string, FlyTarget>;
  /** The starting overview that `resetView` flies back to. */
  start: CameraPose;
  /** Starts a smooth flight of the camera to this pose (1 s, or `durationMs`). */
  fly: (to: CameraPose, durationMs?: number) => void;
  /** The pose `flyTo` uses for this grave: a view of its face with nothing in the way when there is one (`model/clear-view.ts`). */
  poseFor?: (path: string) => CameraPose | undefined;
  /** The box on the page (pixels) that the stone or ghost with this path covers now, or null when it is unknown or behind the camera. */
  screenBoxOf: (path: string) => ScreenBox | null;
  /** True while a flight is moving the camera. */
  isFlying: () => boolean;
  /** The result shot's pose for a grave with a Bury or Resurrect (model/clear-view.ts, `clearResultPose`). */
  resultPoseFor?: (path: string) => CameraPose | undefined;
  /** Ends any flight where the camera is (the tour's Pause). */
  stop?: () => void;
  /** Puts the camera at this pose at once (a cut, under reduced motion). */
  jump?: (to: CameraPose) => void;
  /** Moves the picture sideways by this many pixels (positive to the right) with a short flight, measured at this item's depth. */
  nudge: (pixels: number, path: string) => void;
}

let registered: SceneRegistration | null = null;

/**
 * Makes `registration` the scene that `flyTo` talks to. Returns the function that removes it. A scene that is
 * replaced by a newer one cannot remove the newer one when it goes away late.
 */
export function registerScene(registration: SceneRegistration): () => void {
  registered = registration;
  return () => {
    if (registered === registration) registered = null;
  };
}

/**
 * The result shot after a Bury or Resurrect: eases the camera (a 1 s flight) to a view of the mound or the new stone and its plaque,
 * or cuts there under reduced motion. What is still in the way fades while the grave is in focus.
 * @returns whether the camera moved
 */
export function showResult(path: string, reducedMotion: boolean): boolean {
  const pose = registered?.resultPoseFor?.(path);
  if (!registered || pose === undefined) return false;
  if (reducedMotion && registered.jump) registered.jump(pose);
  else registered.fly(pose);
  setFlownTo(path);
  return true;
}

/**
 * Flies the camera smoothly to the stone or ghost with this path.
 * @returns `true` when a flight was started, `false` when the path is neither a file nor a ghost of the scene, or no scene is on the screen
 */
export function flyTo(path: string): boolean {
  if (registered === null) return false;
  const pose = registered.poseFor?.(path) ?? flyToPose(registered.targets, path);
  if (pose === undefined) return false;
  registered.fly(pose);
  setFlownTo(path); // the signs in front of it fade (scene/focus.ts)
  return true;
}

/**
 * Flies the camera back to the starting overview, with the same smooth movement as `flyTo`, and clears the
 * selection.
 * @returns `true` when the flight was started, `false` when no scene is on the screen (the selection is left alone)
 */
export function resetView(): boolean {
  if (registered === null) return false;
  clearSelection();
  setFlownTo(null);
  registered.fly(registered.start);
  return true;
}

/**
 * The guided tour's camera (guided-tour spec): `flyTo`, or under reduced motion a cut to the same pose.
 * @returns whether the path is in the scene
 */
export function goTo(path: string, cut: boolean): boolean {
  if (!cut || registered?.jump === undefined) return flyTo(path);
  const pose = registered.poseFor?.(path) ?? flyToPose(registered.targets, path);
  if (pose === undefined) return false;
  registered.jump(pose);
  setFlownTo(path);
  return true;
}

/** The tour's slow pan from where the camera is to `to(start)`, the scene's starting overview; a cut under reduced motion. */
export function panTo(to: (start: CameraPose) => CameraPose, seconds: number, cut: boolean): boolean {
  if (registered === null) return false;
  setFlownTo(null);
  const pose = to(registered.start);
  if (cut && registered.jump) registered.jump(pose);
  else registered.fly(pose, seconds * 1000);
  return true;
}

/** Stops the camera where it is: the tour's Pause ends its pan or flight. */
export function stopCamera(): void {
  registered?.stop?.();
}

/** The tour's way back to the overview: `resetView`, or a cut under reduced motion. */
export function overview(cut: boolean): boolean {
  if (registered === null) return false;
  if (!cut || registered.jump === undefined) return resetView();
  clearSelection();
  setFlownTo(null);
  registered.jump(registered.start);
  return true;
}

/** The page box of a stone or ghost now (see `SceneRegistration.screenBoxOf`), or null with no scene. */
export const screenBoxOf = (path: string): ScreenBox | null => registered?.screenBoxOf(path) ?? null;

/** Whether the camera is flying now. */
export const isFlying = (): boolean => registered?.isFlying() ?? false;

/** Moves the picture sideways so the detail panel does not cover the selected item (interface spec, Req 4.8). */
export function nudge(pixels: number, path: string): void {
  if (pixels !== 0) registered?.nudge(pixels, path);
}
