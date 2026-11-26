/**
 * The tour's narration: one <audio> element for every clip (`/tour/<id>.mp3`). The first clip is started inside Take the tour's click,
 * so even browsers that want a click for each sound (Safari) let it play; the element is then allowed to play the rest.
 */
let element: HTMLAudioElement | null = null;
let currentId: string | null = null;

const audio = (): HTMLAudioElement => (element ??= new Audio());
const srcOf = (id: string): string => `${import.meta.env.BASE_URL}tour/${id}.mp3`;

/** Starts a clip from its beginning. Call it in the click that starts the tour for the first clip. */
export function startClip(id: string): void {
  const a = audio();
  currentId = id;
  a.src = srcOf(id);
  a.currentTime = 0;
  void a.play().catch(() => {}); // refused (no click yet) or no file: the captions still run, and the step waits its clip's length
}

/** Whether this clip is the one loaded and has not finished (the first clip, started by the click). */
export const isClipPlaying = (id: string): boolean => currentId === id && element !== null && !element.ended && !element.paused;

/**
 * Resolves when the clip ends, fails, or after `fallbackS` (its length in the manifest, plus a margin), whichever is first, so a clip
 * that never plays cannot stop the tour. `cancelled` is checked so a stopped step resolves nothing late.
 */
export function clipEnded(fallbackS: number): Promise<void> {
  const a = audio();
  return new Promise((resolve) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      a.removeEventListener('ended', finish);
      a.removeEventListener('error', finish);
      window.clearTimeout(timer);
      resolve();
    };
    a.addEventListener('ended', finish);
    a.addEventListener('error', finish);
    const timer = window.setTimeout(finish, fallbackS * 1000);
    if (a.ended) finish();
  });
}

/** How far the loaded clip has played, 0 to 1, or null when it is not this clip or its length is unknown. */
export function clipFraction(id: string): number | null {
  if (currentId !== id || element === null || !Number.isFinite(element.duration) || element.duration <= 0) return null;
  return element.ended ? 1 : element.currentTime / element.duration;
}

export function stopClip(): void {
  if (element === null) return;
  element.pause();
  currentId = null;
}

/** Muted when the user turns sound off during the tour; on again when they turn it back on. */
export function setClipMuted(muted: boolean): void {
  audio().muted = muted;
}

/** For the browser checks: what is loaded and whether it is muted. */
export const clipDebug = (): { id: string | null; muted: boolean; paused: boolean } => ({ id: currentId, muted: element?.muted ?? false, paused: element?.paused ?? true });
