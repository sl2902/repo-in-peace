/**
 * Compares a re-run of a graveyard with the committed file, and says whether it changed only what it should (docs/backlog.md,
 * "Before submission"): for demo.repoinpeace, `meta.historyStartDate` added (the adaptive hot window) and `analyser/src/bin.ts` no
 * longer unused (the per-folder Knip config). Everything else, the hot set and the tour's graves above all, must be identical.
 *
 *   npx tsx scripts/check-rerun.ts <committed.graveyard.json> <new.graveyard.json>
 */
import { readFileSync } from 'node:fs';
import type { FileEntry, Graveyard } from '@shared/graveyard-schema';
import { validateGraveyard } from '@shared/graveyard-schema';
import { TOUR_GRAVES } from '../src/tour/script';

const ALLOWED_FILE = 'analyser/src/bin.ts';
const ALLOWED_META = new Set(['historyStartDate']);

const read = (path: string): Graveyard => JSON.parse(readFileSync(path, 'utf8')) as Graveyard;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function compare(before: Graveyard, after: Graveyard): { problems: string[]; notes: string[] } {
  const problems: string[] = [];
  const notes: string[] = [];
  const valid = validateGraveyard(after);
  if (!valid.ok) problems.push(`the new file is not valid: ${valid.errors.slice(0, 3).join('; ')}`);

  // meta: only the allowed keys may differ.
  const keys = new Set([...Object.keys(before.meta), ...Object.keys(after.meta)]);
  for (const k of keys) {
    const a = (before.meta as unknown as Record<string, unknown>)[k];
    const b = (after.meta as unknown as Record<string, unknown>)[k];
    if (same(a, b)) continue;
    (ALLOWED_META.has(k) ? notes : problems).push(`meta.${k}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`);
  }

  // Files: the same paths; only bin.ts may change.
  const byPath = (g: Graveyard) => new Map(g.files.map((f) => [f.path, f]));
  const was = byPath(before);
  const now = byPath(after);
  for (const p of was.keys()) if (!now.has(p)) problems.push(`file gone: ${p}`);
  for (const p of now.keys()) if (!was.has(p)) problems.push(`file new: ${p}`);
  for (const [p, a] of was) {
    const b = now.get(p);
    if (b === undefined) continue;
    const fields = (Object.keys({ ...a, ...b }) as Array<keyof FileEntry>).filter((k) => !same(a[k], b[k]));
    if (fields.length === 0) continue;
    const line = `${p}: ${fields.map((k) => `${k} ${JSON.stringify(a[k])} → ${JSON.stringify(b[k])}`).join(', ')}`;
    (p === ALLOWED_FILE ? notes : problems).push(line);
  }
  if (!same(before.ghosts, after.ghosts)) problems.push('the ghosts differ');
  if (!same(before.folders, after.folders)) problems.push('the folders differ');

  // The hot set, and the tour's graves, spelled out (any change is already a problem above).
  const hot = (g: Graveyard) => g.files.filter((f) => f.hot).map((f) => `${f.path}:${f.recentCommits}`).sort();
  if (same(hot(before), hot(after))) notes.push(`hot set unchanged: ${hot(after).length} files`);
  else problems.push(`hot set changed: ${hot(before).join(', ')} → ${hot(after).join(', ')}`);
  const tour = (g: Graveyard) => TOUR_GRAVES.map((p) => g.files.find((f) => f.path === p) ?? g.ghosts.find((x) => x.path === p) ?? null);
  if (same(tour(before), tour(after))) notes.push(`tour graves unchanged: ${TOUR_GRAVES.length}`);
  else problems.push('a tour grave changed');
  return { problems, notes };
}

if (process.argv[1]?.endsWith('check-rerun.ts')) {
  const [beforePath, afterPath] = process.argv.slice(2);
  if (beforePath === undefined || afterPath === undefined) {
    console.error('Usage: npx tsx scripts/check-rerun.ts <committed.graveyard.json> <new.graveyard.json>');
    process.exitCode = 2;
  } else {
    const { problems, notes } = compare(read(beforePath), read(afterPath));
    for (const n of notes) console.log(`ok    ${n}`);
    for (const p of problems) console.log(`FAIL  ${p}`);
    console.log(problems.length === 0 ? 'Only the expected changes.' : `${problems.length} unexpected changes.`);
    process.exitCode = problems.length === 0 ? 0 : 1;
  }
}
