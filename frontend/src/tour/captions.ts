/** The tour's rolling captions (guided-tour spec): pure, and with no JSON import, so the browser checks can load it too. */

/**
 * A caption cut into the pieces shown one after another while its clip plays: whole sentences, joined while they fit in `max`
 * characters (two lines of the band). Joined with spaces they give the caption back.
 */
export const CHUNK_MAX = 130;
export function captionChunks(caption: string, max: number = CHUNK_MAX): string[] {
  const sentences = caption.trim().split(/(?<=[.!?])\s+/);
  const out: string[] = [];
  for (const s of sentences) {
    const last = out.at(-1);
    if (last !== undefined && last.length + 1 + s.length <= max) out[out.length - 1] = `${last} ${s}`;
    else out.push(s);
  }
  return out;
}
/** Which piece shows at this fraction of the clip: each starts where its characters start in the whole caption. */
export function chunkAt(chunks: readonly string[], fraction: number): number {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  let before = 0;
  let index = 0;
  for (let i = 0; i < chunks.length; i++) {
    if (before / total <= fraction) index = i;
    before += chunks[i]!.length;
  }
  return index;
}
