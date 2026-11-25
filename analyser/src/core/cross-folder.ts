import type { ImporterEntry } from './import-graph';

/**
 * Knip runs in each --knip-dir folder on its own, so it can't see an import from one folder into another (analyser/ importing
 * shared/vocabulary.ts). Pure: the files Knip calls unused that are used after all, because a used file in another Knip folder imports
 * them, and then, in turn, whatever unused file those import (Knip would have counted it, had it seen its importer). Sorted.
 *
 * @param knipDirs the folders Knip ran in ("" for the clone root); a file belongs to the longest that contains it.
 */
export function usedAcrossFolders(
  files: ReadonlyArray<{ path: string; unused: boolean }>,
  importedBy: ReadonlyMap<string, readonly ImporterEntry[]>,
  knipDirs: readonly string[],
): string[] {
  if (knipDirs.length < 2) return [];
  const folderOf = (path: string): string | undefined =>
    [...knipDirs].sort((a, b) => b.length - a.length).find((d) => d === '' || path === d || path.startsWith(`${d}/`));
  const unused = new Set(files.filter((f) => f.unused).map((f) => f.path));
  const used = (path: string): boolean => !unused.has(path);
  const out = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const path of unused) {
      if (out.has(path)) continue;
      const from = importedBy.get(path) ?? [];
      const reached = from.some((i) => (used(i.path) && folderOf(i.path) !== folderOf(path)) || out.has(i.path));
      if (reached) {
        out.add(path);
        changed = true;
      }
    }
  }
  return [...out].sort();
}
