import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Graveyard } from '@shared/graveyard-schema';
import { compare } from './check-rerun';

/** The committed file is the re-run: bin.ts used, the history start recorded. */
const expected = (): Graveyard => JSON.parse(readFileSync(new URL('../public/graveyards/demo.repoinpeace.graveyard.json', import.meta.url), 'utf8')) as Graveyard;
/** The file before the re-run, as it was: bin.ts unused, no history start. */
const committed = (): Graveyard => {
  const g = expected();
  delete g.meta.historyStartDate;
  const bin = g.files.find((f) => f.path === 'analyser/src/bin.ts')!;
  bin.unused = true;
  bin.decayScore = 0.6;
  return g;
};

describe('check-rerun', () => {
  it('passes the expected changes, and names them', () => {
    const r = compare(committed(), expected());
    expect(r.problems).toEqual([]);
    expect(r.notes.join('\n')).toMatch(/meta\.historyStartDate/);
    expect(r.notes.join('\n')).toMatch(/analyser\/src\/bin\.ts: unused true → false/);
    expect(r.notes.join('\n')).toMatch(/hot set unchanged: 13 files/);
  });
  it('fails on any other change: a hot file, a tour grave, a meta value', () => {
    const hot = expected();
    hot.files.find((f) => f.path === 'frontend/src/App.tsx')!.recentCommits = 9;
    expect(compare(committed(), hot).problems.join('\n')).toMatch(/App\.tsx.*recentCommits|hot set changed/);
    const tour = expected();
    tour.files.find((f) => f.path === 'frontend/scripts/make-brand.mjs')!.eulogy = 'other';
    expect(compare(committed(), tour).problems).toContain('a tour grave changed');
    const meta = expected();
    meta.meta.analysedAt = '2026-11-28T00:00:00.000Z';
    expect(compare(committed(), meta).problems.join('\n')).toMatch(/meta\.analysedAt/);
  });
});
