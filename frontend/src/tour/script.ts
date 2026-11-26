import type { FactId } from '@shared/vocabulary';
import type { CameraPose } from '../model/camera-pose';
import { DIG_MIN_MS } from '../model/digging-timing';
import { OPENING_DURATION_MS } from '../model/framing';
import { endOf } from '../model/gravedigger';
import { RISE_END_S } from '../model/pr-scene';
import narration from './narration.json';

/**
 * The guided tour (guided-tour spec): its steps, the graves it uses, its state machine and its planned timing. Pure: the runner
 * (Tour.tsx) does what the actions say. One graveyard, Repo In Peace itself.
 */

export const TOUR_GRAVEYARD = 'demo.repoinpeace';

export type Action =
  | { kind: 'boot' }
  | { kind: 'opening' }
  | { kind: 'pan'; seconds: number }
  | { kind: 'fly'; path: string; legend?: FactId }
  | { kind: 'select'; path: string }
  | { kind: 'bury'; path: string }
  | { kind: 'resurrect'; path: string }
  | { kind: 'result'; path: string }
  | { kind: 'overview' }
  | { kind: 'endCard' }
  | { kind: 'hold'; seconds: number };

export interface Step {
  /** As in narration.json. */
  id: string;
  actions: Action[];
}

export const GRAVES = {
  clean: 'frontend/src/ui/Landing.tsx',
  mossy: 'frontend/src/model/witch.ts',
  leaning: 'frontend/src/model/layout.ts',
  candle: 'frontend/src/App.tsx',
  bury: 'frontend/scripts/make-brand.mjs',
  ghost: 'frontend/src/ui/useGraveyardLoad.ts',
} as const;
/** Every grave the tour flies to, selects or acts on: they start in their snapshot state (store/pr-store.ts `stashPrs`). */
export const TOUR_GRAVES: readonly string[] = Object.values(GRAVES);
/** Never visited: the npx entry, which Knip can't see and the data shows cracked (docs/backlog.md). */
export const NEVER_VISITED: readonly string[] = ['analyser/src/bin.ts'];

export const STEPS: readonly Step[] = [
  { id: 'intro', actions: [{ kind: 'boot' }, { kind: 'opening' }] },
  { id: 'idea', actions: [{ kind: 'pan', seconds: 12 }] },
  {
    id: 'stones',
    actions: [
      { kind: 'fly', path: GRAVES.clean, legend: 'fresh' },
      { kind: 'hold', seconds: 3 },
      { kind: 'fly', path: GRAVES.mossy, legend: 'stale' },
      { kind: 'hold', seconds: 3 },
      { kind: 'fly', path: GRAVES.leaning, legend: 'ancient' },
      { kind: 'hold', seconds: 3 },
      { kind: 'fly', path: GRAVES.candle, legend: 'hot' },
      { kind: 'hold', seconds: 3 },
    ],
  },
  { id: 'cracked', actions: [{ kind: 'fly', path: GRAVES.bury, legend: 'unused' }, { kind: 'hold', seconds: 2 }, { kind: 'select', path: GRAVES.bury }, { kind: 'hold', seconds: 4 }] },
  { id: 'bury', actions: [{ kind: 'bury', path: GRAVES.bury }, { kind: 'result', path: GRAVES.bury }, { kind: 'hold', seconds: 1.5 }] },
  { id: 'resurrect', actions: [{ kind: 'fly', path: GRAVES.ghost, legend: 'ghost' }, { kind: 'select', path: GRAVES.ghost }, { kind: 'hold', seconds: 1.5 }, { kind: 'resurrect', path: GRAVES.ghost }, { kind: 'result', path: GRAVES.ghost }, { kind: 'hold', seconds: 1.5 }] },
  { id: 'end', actions: [{ kind: 'overview' }, { kind: 'endCard' }] },
];

/**
 * Where the idea step's slow pan ends: the overview turned about its look-at point by `PAN_DEGREES`, a little closer and lower, so the
 * rows slide past. Pure, from the scene's own starting overview.
 */
export const PAN_DEGREES = 32;
export function panPose(start: CameraPose): CameraPose {
  const a = (PAN_DEGREES * Math.PI) / 180;
  const dx = start.position.x - start.target.x;
  const dz = start.position.z - start.target.z;
  const closer = 0.82;
  return {
    target: start.target,
    position: {
      x: start.target.x + (dx * Math.cos(a) - dz * Math.sin(a)) * closer,
      y: start.target.y + (start.position.y - start.target.y) * 0.78,
      z: start.target.z + (dx * Math.sin(a) + dz * Math.cos(a)) * closer,
    },
  };
}

/** The kind of grave a tour path is: the ghost is the one deleted file, the rest are stones. */
export const kindOf = (path: string): 'file' | 'ghost' => (path === GRAVES.ghost ? 'ghost' : 'file');

export interface NarrationStep {
  id: string;
  text: string;
  caption?: string;
  voice?: string;
}
export const NARRATION: readonly NarrationStep[] = (narration as { steps: NarrationStep[] }).steps;
export const captionOf = (id: string): string => {
  const n = NARRATION.find((s) => s.id === id);
  return n?.caption ?? n?.text ?? '';
};

export interface Manifest {
  steps: Record<string, { file: string; seconds: number; hash: string }>;
}

// ---- Timing ----

const FLIGHT_S = 1;
/** After both the narration and the actions: a breath before the next step. */
export const BREATH_S = 0.6;
/** The boot screen's typing, at its own pace, with the demo list: about 2.5 s; then the digging screen's beat. */
const BOOT_S = 2.5;
/** The gravedigger's shortest sequence, a request that returns at once (model/gravedigger.ts). */
const DIG_SEQUENCE_S = endOf({ start: 0, outcome: { kind: 'success', at: 0 } }) / 1000;

/** How long an action takes on its own, in seconds. */
export function actionSeconds(a: Action): number {
  switch (a.kind) {
    case 'boot':
      return BOOT_S + DIG_MIN_MS / 1000;
    case 'opening':
      return OPENING_DURATION_MS / 1000;
    case 'pan':
    case 'hold':
      return a.seconds;
    case 'fly':
    case 'result':
    case 'overview':
      return FLIGHT_S;
    case 'select':
    case 'endCard':
      return 0;
    case 'bury':
      return DIG_SEQUENCE_S;
    case 'resurrect':
      return RISE_END_S;
  }
}

/** A step lasts as long as the longer of its narration and its actions, plus the breath. */
export const stepSeconds = (step: Step, manifest: Manifest): number =>
  Math.max(manifest.steps[step.id]?.seconds ?? 0, step.actions.reduce((t, a) => t + actionSeconds(a), 0)) + BREATH_S;

export const plannedSeconds = (manifest: Manifest, steps: readonly Step[] = STEPS): number => steps.reduce((t, s) => t + stepSeconds(s, manifest), 0);
export const PLANNED_MIN_S = 110;
export const PLANNED_MAX_S = 150;

// ---- The state machine ----

export type TourPhase = 'playing' | 'paused' | 'ended' | 'exited';
export interface TourState {
  step: number;
  phase: TourPhase;
}
export type TourEvent = 'next' | 'back' | 'pause' | 'resume' | 'cameraInput' | 'exit' | 'stepDone' | 'replay';

export const startTour = (): TourState => ({ step: 0, phase: 'playing' });

/**
 * The next state. Total: every event is valid in every state, and one that doesn't apply leaves the state as it is. Next and Back go to
 * the start of a step (the runner sets the scene up for it); stepDone moves on, and after the last step the tour has ended (the end
 * card stays). Exit is final; Replay starts again from an ended tour.
 */
export function tour(state: TourState, event: TourEvent, steps: number = STEPS.length): TourState {
  if (state.phase === 'exited') return state;
  switch (event) {
    case 'exit':
      return { ...state, phase: 'exited' };
    case 'replay':
      return state.phase === 'ended' ? startTour() : state;
    case 'pause':
    case 'cameraInput':
      return state.phase === 'playing' ? { ...state, phase: 'paused' } : state;
    case 'resume':
      return state.phase === 'paused' ? { ...state, phase: 'playing' } : state;
    case 'stepDone':
      if (state.phase !== 'playing') return state;
      return state.step + 1 >= steps ? { step: steps - 1, phase: 'ended' } : { step: state.step + 1, phase: 'playing' };
    case 'next':
      if (state.phase === 'ended' || state.step + 1 >= steps) return state;
      return { step: state.step + 1, phase: 'playing' };
    case 'back':
      if (state.step === 0) return state.phase === 'ended' ? state : { step: 0, phase: 'playing' };
      return { step: state.step - 1, phase: 'playing' };
  }
}

/** Every grave an action names. */
export const gravesOf = (steps: readonly Step[] = STEPS): string[] =>
  steps.flatMap((s) => s.actions.flatMap((a) => ('path' in a ? [a.path] : [])));
