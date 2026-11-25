import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import type { SceneModel } from '../model/scene-model';
import { isReducedMotion } from './animation-clock';
import { showResult } from './api';
import { currentOverrides, frameOf } from './pr-overrides';

/**
 * The result shot (result shot request): once a Bury's stake stands on its mound, or a Resurrect's new stone and stake have formed,
 * the camera eases to a view where both they and the plaque can be seen (scene/api.ts `showResult`), once per pull request of this
 * session. Not for graves found open on load (the visitor didn't just act on them), and a cut under reduced motion.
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
      showResult(o.path, isReducedMotion());
    }
  });
  return null;
}
