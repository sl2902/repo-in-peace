import fc from 'fast-check';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Graveyard } from '@shared/graveyard-schema';
import {
  NARRATION,
  NEVER_VISITED,
  PLANNED_MAX_S,
  PLANNED_MIN_S,
  STEPS,
  TOUR_GRAVES,
  TOUR_GRAVEYARD,
  captionOf,
  gravesOf,
  plannedSeconds,
  startTour,
  tour,
  type Manifest,
  type TourEvent,
} from './script';

const MANIFEST_URL = new URL('../../public/tour/manifest.json', import.meta.url);
const graveyard = JSON.parse(readFileSync(new URL(`../../public/graveyards/${TOUR_GRAVEYARD}.graveyard.json`, import.meta.url), 'utf8')) as Graveyard;

/** Until the real clips exist: each step's narration at 150 words a minute. */
const estimated = (): Manifest => ({
  steps: Object.fromEntries(NARRATION.map((n) => [n.id, { file: `${n.id}.mp3`, seconds: n.text.split(/\s+/).length / 2.5, hash: '' }])),
});
const manifest = (): Manifest => (existsSync(MANIFEST_URL) ? (JSON.parse(readFileSync(MANIFEST_URL, 'utf8')) as Manifest) : estimated());

describe('P1: the steps', () => {
  it('run in the narration\'s order, each with words, and with a clip in the manifest', () => {
    expect(STEPS.map((s) => s.id)).toEqual(NARRATION.map((n) => n.id));
    for (const s of STEPS) expect(captionOf(s.id).length, s.id).toBeGreaterThan(20);
    const m = manifest();
    for (const s of STEPS) expect(m.steps[s.id], `${s.id} in the manifest`).toBeDefined();
  });

  it('use only the tour\'s graves, which exist in the data as they should, and never the npx entry', () => {
    for (const p of gravesOf()) expect(TOUR_GRAVES).toContain(p);
    for (const p of NEVER_VISITED) expect(gravesOf()).not.toContain(p);
    const file = (p: string) => graveyard.files.find((f) => f.path === p);
    expect(file('frontend/src/ui/Landing.tsx')?.decayState).toBe('fresh');
    expect(file('frontend/src/model/witch.ts')?.decayState).toBe('stale');
    expect(file('frontend/src/model/layout.ts')?.decayState).toBe('ancient');
    expect(file('frontend/src/App.tsx')?.hot).toBe(true);
    expect(file('frontend/src/App.tsx')?.recentCommits).toBe(17); // the narration says seventeen
    expect(file('frontend/scripts/make-brand.mjs')).toMatchObject({ unused: true, importedBy: [] });
    expect(graveyard.ghosts.map((g) => g.path)).toContain('frontend/src/ui/useGraveyardLoad.ts');
  });

  it('say what the data says: the thresholds of the "counted in days" line, and FSN in 1993', () => {
    expect(graveyard.meta.thresholds).toMatchObject({ staleAfterDays: 1, ancientAfterDays: 3 });
    expect(captionOf('intro')).toContain('1993');
    expect(captionOf('stones')).toContain('counted in days');
  });
});

describe('P2: the state machine', () => {
  const event = fc.constantFrom<TourEvent>('next', 'back', 'pause', 'resume', 'cameraInput', 'exit', 'stepDone', 'replay');
  it('stays valid for any events: the step in range, exit final, pause then resume back to playing', () => {
    fc.assert(
      fc.property(fc.array(event, { maxLength: 60 }), (events) => {
        let s = startTour();
        for (const e of events) {
          const before = s;
          s = tour(s, e);
          expect(s.step >= 0 && s.step < STEPS.length).toBe(true);
          if (before.phase === 'exited') expect(s).toBe(before);
          if (e === 'exit') expect(s.phase).toBe('exited');
          if (before.phase === 'playing' && e === 'pause') expect(tour(s, 'resume')).toEqual(before);
        }
      }),
    );
  });

  it('moves on step by step to the end, where the end card stays; back and next at the ends do nothing', () => {
    let s = startTour();
    expect(tour(s, 'back')).toEqual(s);
    for (let i = 0; i < STEPS.length; i++) s = tour(s, 'stepDone');
    expect(s).toEqual({ step: STEPS.length - 1, phase: 'ended' });
    expect(tour(s, 'next')).toEqual(s);
    expect(tour(s, 'replay')).toEqual(startTour());
    expect(tour(tour(startTour(), 'cameraInput'), 'stepDone').phase).toBe('paused'); // paused: no step ends
  });
});

describe('P3: the planned length', () => {
  it('is 1:50 to 2:30 (the committed manifest once generated; until then, the text at 150 words a minute)', () => {
    const total = plannedSeconds(manifest());
    expect(total).toBeGreaterThanOrEqual(PLANNED_MIN_S);
    expect(total).toBeLessThanOrEqual(PLANNED_MAX_S);
  });
});
