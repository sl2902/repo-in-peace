import { existsSync, readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Manifest } from './script';
import { ALL_NARRATION } from './script';

/** Every narration clip the manifest names is in public/tour/, and in the build output when there is one (dist/ is what Vercel serves). */
const manifest = JSON.parse(readFileSync(new URL('../../public/tour/manifest.json', import.meta.url), 'utf8')) as Manifest;
const at = (root: string, file: string) => new URL(`../../${root}${file}`, import.meta.url);

describe('the narration clips', () => {
  it('the manifest has an entry for every narration step', () => {
    expect(Object.keys(manifest.steps).sort()).toEqual(ALL_NARRATION.map((n) => n.id).sort());
  });
  it('every manifest entry has its file in public/tour/', () => {
    const missing = Object.values(manifest.steps).filter((e) => !existsSync(at('public', e.file))).map((e) => e.file);
    expect(missing).toEqual([]);
  });
  // Only a build made after the current clips says anything about them: an older dist/ (or none) is skipped. Vercel builds its own.
  const built = new URL('../../dist/index.html', import.meta.url);
  const fresh = existsSync(built) && statSync(built).mtimeMs >= statSync(new URL('../../public/tour/manifest.json', import.meta.url)).mtimeMs;
  it.skipIf(!fresh)('every manifest entry has its file in the build output (dist/tour/), after npm run build', () => {
    const missing = Object.values(manifest.steps).filter((e) => !existsSync(at('dist', e.file))).map((e) => e.file);
    expect(missing).toEqual([]);
  });
});
