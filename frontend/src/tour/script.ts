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
  /** `panel: false`: the pink ring and the legend only, the detail panel hidden (the stones steps, so the legend stays open). */
  | { kind: 'select'; path: string; panel?: false }
  | { kind: 'panel'; id: 'stats' | 'list' }
  /** Types `query` into the search box, then picks the result for `path` (which flies there and selects it). */
  | { kind: 'search'; query: string; path: string }
  /** The hover label for this stone, as if the pointer were on it. */
  | { kind: 'hover'; path: string }
  /** Every panel collapsed, the selection and the hover cleared. */
  | { kind: 'collapse' }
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
  search: 'frontend/src/model/sky-director.ts',
  hover: 'frontend/src/model/sky-director.test.ts',
} as const;
export const SEARCH_QUERY = 'sky';
/** Every grave the tour flies to, selects or acts on: they start in their snapshot state (store/pr-store.ts `stashPrs`). */
export const TOUR_GRAVES: readonly string[] = Object.values(GRAVES);
/** Never visited: the npx entry (once a Knip miss shown cracked; used since the per-folder Knip config), kept out of the tour. */
export const NEVER_VISITED: readonly string[] = ['analyser/src/bin.ts'];

function stoneStep(id: string, path: string, legend: FactId, holdS: number): Step {
  return { id, actions: [{ kind: 'fly', path, legend }, { kind: 'select', path, panel: false }, { kind: 'hold', seconds: holdS }] };
}

export const STEPS: readonly Step[] = [
  { id: 'intro', actions: [{ kind: 'boot' }, { kind: 'opening' }] },
  { id: 'idea', actions: [{ kind: 'pan', seconds: 12 }] },
  // One clip per stone, so each flight starts with its sentence; each stone is selected (the ring) with its legend entry marked.
  stoneStep('stones-fresh', GRAVES.clean, 'fresh', 3),
  stoneStep('stones-stale', GRAVES.mossy, 'stale', 2.5),
  stoneStep('stones-ancient', GRAVES.leaning, 'ancient', 3),
  stoneStep('stones-hot', GRAVES.candle, 'hot', 3),
  { id: 'cracked', actions: [{ kind: 'fly', path: GRAVES.bury, legend: 'unused' }, { kind: 'hold', seconds: 2 }, { kind: 'select', path: GRAVES.bury }, { kind: 'hold', seconds: 4 }] },
  {
    id: 'explore',
    actions: [
      { kind: 'panel', id: 'stats' },
      { kind: 'hold', seconds: 2.5 },
      { kind: 'panel', id: 'list' },
      { kind: 'hold', seconds: 3 },
      { kind: 'search', query: SEARCH_QUERY, path: GRAVES.search },
      { kind: 'hold', seconds: 1.5 },
      { kind: 'hover', path: GRAVES.hover },
      { kind: 'hold', seconds: 3 },
      { kind: 'collapse' },
    ],
  },
  { id: 'bury', actions: [{ kind: 'fly', path: GRAVES.bury }, { kind: 'select', path: GRAVES.bury }, { kind: 'hold', seconds: 0.6 }, { kind: 'bury', path: GRAVES.bury }, { kind: 'result', path: GRAVES.bury }, { kind: 'hold', seconds: 1.5 }] },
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
  instructions?: string;
  /** False: a clip for the video (the Kiro section), not a tour step. */
  tour?: boolean;
}
/** Every clip of the narration source, the tour's and the video's. */
export const ALL_NARRATION: readonly NarrationStep[] = (narration as { steps: NarrationStep[] }).steps;
/** The tour's steps' narration, in order. */
export const NARRATION: readonly NarrationStep[] = ALL_NARRATION.filter((n) => n.tour !== false);
export const captionOf = (id: string): string => {
  const n = ALL_NARRATION.find((s) => s.id === id);
  return n?.caption ?? n?.text ?? '';
};

export { CHUNK_MAX, captionChunks, chunkAt } from './captions';

export interface Manifest {
  steps: Record<string, { file: string; seconds: number; hash: string }>;
}

// ---- Timing ----

const FLIGHT_S = 1;
/** Typing the search query, a letter at a time, and a beat on the results before one is picked. */
export const SEARCH_LETTER_S = 0.18;
export const SEARCH_TYPING_S = SEARCH_QUERY.length * SEARCH_LETTER_S + 0.8;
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
    case 'search':
      return SEARCH_TYPING_S + FLIGHT_S;
    case 'select':
    case 'panel':
    case 'hover':
    case 'collapse':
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
 * card stays). Exit is final; Replay starts again from the last step or an ended tour (the end card).
 */
export function tour(state: TourState, event: TourEvent, steps: number = STEPS.length): TourState {
  if (state.phase === 'exited') return state;
  switch (event) {
    case 'exit':
      return { ...state, phase: 'exited' };
    case 'replay':
      // From the end card: it shows while the last step's narration still plays, so the last step counts as well as the end.
      return state.phase === 'ended' || state.step === steps - 1 ? startTour() : state;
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
