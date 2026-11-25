import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { usedAcrossFolders } from './cross-folder';

const by = (pairs: Array<[string, string[]]>) => new Map(pairs.map(([p, from]) => [p, from.map((path) => ({ path }))]));

describe('usedAcrossFolders', () => {
  const files = [
    { path: 'shared/vocabulary.ts', unused: true },
    { path: 'shared/words.ts', unused: true }, // imported only by vocabulary.ts
    { path: 'shared/dead.ts', unused: true }, // imported by nothing
    { path: 'analyser/src/eulogy-input.ts', unused: false },
    { path: 'analyser/src/old.ts', unused: true },
    { path: 'analyser/src/older.ts', unused: true }, // imported only by old.ts, in its own folder
  ];
  const graph = by([
    ['shared/vocabulary.ts', ['analyser/src/eulogy-input.ts']],
    ['shared/words.ts', ['shared/vocabulary.ts']],
    ['analyser/src/older.ts', ['analyser/src/old.ts']],
  ]);

  it('marks a file used when a used file in another Knip folder imports it, and what it imports in turn', () => {
    expect(usedAcrossFolders(files, graph, ['analyser', 'shared'])).toEqual(['shared/vocabulary.ts', 'shared/words.ts']);
  });

  it('leaves an import inside one folder to Knip, and changes nothing with one Knip folder', () => {
    expect(usedAcrossFolders(files, graph, ['analyser', 'shared'])).not.toContain('analyser/src/older.ts');
    expect(usedAcrossFolders(files, graph, [''])).toEqual([]);
    expect(usedAcrossFolders(files, graph, [])).toEqual([]);
  });

  it('P: every file it returns was unused, and is imported by a used file of another folder or by one it returns', () => {
    const paths = ['a/1.ts', 'a/2.ts', 'b/1.ts', 'b/2.ts', 'c/1.ts'];
    fc.assert(
      fc.property(fc.array(fc.boolean(), { minLength: 5, maxLength: 5 }), fc.array(fc.tuple(fc.nat(4), fc.nat(4)), { maxLength: 10 }), (flags, edges) => {
        const fs = paths.map((path, i) => ({ path, unused: flags[i]! }));
        const g = new Map<string, Array<{ path: string }>>();
        for (const [to, from] of edges) if (to !== from) g.set(paths[to]!, [...(g.get(paths[to]!) ?? []), { path: paths[from]! }]);
        const out = new Set(usedAcrossFolders(fs, g, ['a', 'b', 'c']));
        const isUnused = (p: string) => fs.find((f) => f.path === p)!.unused;
        for (const p of out) {
          expect(isUnused(p)).toBe(true);
          const dir = p.split('/')[0];
          expect((g.get(p) ?? []).some((i) => (!isUnused(i.path) && i.path.split('/')[0] !== dir) || out.has(i.path))).toBe(true);
        }
      }),
    );
  });
});
