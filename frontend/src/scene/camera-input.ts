/**
 * When the user last moved the camera themselves (a drag, a scroll, a fly key), as `performance.now()`. The result shot is skipped
 * when the user has moved the camera since confirming the Bury or Resurrect (scene/ResultShot.tsx).
 */
let lastAt = Number.NEGATIVE_INFINITY;
export const markCameraInput = (at: number = performance.now()): void => {
  lastAt = at;
};
export const lastCameraInputAt = (): number => lastAt;
