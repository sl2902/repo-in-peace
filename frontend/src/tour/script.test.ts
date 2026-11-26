import fc from 'fast-check';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Graveyard } from '@shared/graveyard-schema';
import { SPEED, VOICE, stepHash } from '../../scripts/make-narration';
import {
  ALL_NARRATION,
  NARRATION,
  NEVER_VISITED,
  PLANNED_MAX_S,
  PLANNED_MIN_S,
  STEPS,
  TOUR_GRAVES,
  TOUR_GRAVEYARD,
  CHUNK_MAX,
  captionChunks,
  captionOf,
  chunkAt,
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
const committed = (): (Manifest & { speed?: number }) | null => (existsSync(MANIFEST_URL) ? (JSON.parse(readFileSync(MANIFEST_URL, 'utf8')) as Manifest) : null);
/** The steps whose committed clip is missing, or was made from other words or settings (the script's own hash). */
const staleClips = (): string[] => {
  const m = committed();
  return ALL_NARRATION.filter((n) => m?.steps[n.id]?.hash !== stepHash(n, n.voice ?? VOICE, m?.speed ?? SPEED)).map((n) => n.id);
};
/** The committed clips' lengths while they match the narration; until the narration is generated again, the estimate. */
const manifest = (): Manifest => (staleClips().length === 0 ? committed()! : estimated());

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
    expect(captionOf('idea')).toContain('counted in days');
  });

  it('have their committed clips made from the narration as it is now (else: npm run narration)', () => {
    expect(staleClips()).toEqual([]);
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
  it('is 1:50 to 2:30 (the committed clips while they match the narration; else the text at 150 words a minute)', () => {
    const total = plannedSeconds(manifest());
    expect(total).toBeGreaterThanOrEqual(PLANNED_MIN_S);
    expect(total).toBeLessThanOrEqual(PLANNED_MAX_S);
  });
});

describe('rolling captions', () => {
  it('cut every caption into whole sentences that fit two lines, and give it back when joined', () => {
    for (const n of NARRATION) {
      const chunks = captionChunks(captionOf(n.id));
      expect(chunks.join(' '), n.id).toBe(captionOf(n.id));
      for (const c of chunks) expect(c.length, `${n.id}: ${c}`).toBeLessThanOrEqual(CHUNK_MAX);
    }
  });
  it('show the pieces in order as the clip plays', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ minLength: 1, maxLength: 40 }), { minLength: 1, maxLength: 6 }), fc.double({ min: 0, max: 1, noNaN: true }), fc.double({ min: 0, max: 1, noNaN: true }), (chunks, a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        expect(chunkAt(chunks, 0)).toBe(0);
        expect(chunkAt(chunks, lo)).toBeLessThanOrEqual(chunkAt(chunks, hi));
        expect(chunkAt(chunks, 1)).toBe(chunks.length - 1);
      }),
    );
  });
});
