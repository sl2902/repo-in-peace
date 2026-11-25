import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { SceneModel } from '../model/scene-model';
import { isReducedMotion } from './animation-clock';
import { showResult } from './api';
import { lastCameraInputAt } from './camera-input';
import { getSelection } from '../store/selection-store';
import { getPrSession, graveKey } from '../store/pr-store';
import { currentOverrides, frameOf } from './pr-overrides';

/**
 * The result shot (result shot request): once a Bury's stake stands on its mound, or a Resurrect's new stone and stake have formed,
 * the camera eases to a view where both they and the plaque can be seen (scene/api.ts `showResult`), once per pull request of this
 * session. Not for graves found open on load (the visitor didn't just act on them), nor when the user has moved the camera since
 * confirming; a drag, scroll or fly key during the shot ends it (CameraRig). A cut under reduced motion. The tour calls `showResult`
 * itself, so it always plays.
 */
export function ResultShot({ model }: { model: SceneModel }) {
  const shown = useRef(new Set<string>());
  useFrame(() => {
    for (const o of currentOverrides(model)) {
      if (o.found || shown.current.has(o.path)) continue;
      const frame = frameOf(o);
      const done = frame.kind === 'buried' ? frame.stake >= 1 : frame.solid >= 1;
      if (!done) continue;
      shown.current.add(o.path);
      // Not when the user has moved the camera since confirming: they are looking where they chose.
      const requestedAt = getPrSession().prs.get(graveKey(o.kind === 'buried' ? 'file' : 'ghost', o.path))?.requestedAt ?? 0;
      if (lastCameraInputAt() > requestedAt) continue;
      // Nor when another grave has been selected meanwhile (a cleared selection is fine: an empty-ground click).
      const selected = getSelection();
      if (selected !== null && selected.path !== o.path) continue;
      showResult(o.path, isReducedMotion());
    }
  });
  return null;
}
