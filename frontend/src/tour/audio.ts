/**
 * The tour's narration, through Web Audio (guided-tour spec, Req 5.2 revised). One AudioContext of its own, created and resumed inside
 * Take the tour's click: once running, autoplay rules (Brave's "user gesture required", Safari's) don't block it again, so later steps
 * start their clips without a click of their own. Every clip is downloaded and decoded at the start, so no step waits on a download.
 *
 * The narration has nothing to do with the app's speaker button (that is the crickets and effects): the tour's Pause stops it, and the
 * tour's Mute narration silences it. A clip that fails to load or play logs a warning and is skipped; the step still lasts its length
 * (the tour's own fallback timer), so the tour and its captions go on.
 */

type Ctor = typeof AudioContext;

let ctx: AudioContext | null = null;
let out: GainNode | null = null;
const buffers = new Map<string, Promise<AudioBuffer | null>>();
/** The clips' bytes, fetched before the tour starts (the landing page asks for them), decoded once the context exists. */
const bytes = new Map<string, Promise<ArrayBuffer>>();
/** How long a step waits for its clip to load before going on with captions only. */
export const LOAD_TIMEOUT_S = 25;
const failed = new Set<string>();
let muted = false;

interface Playing {
  id: string;
  /** Resolves true once its sound has started, false if it can't (failed, stopped). */
  started: Promise<boolean>;
  setStarted: (ok: boolean) => void;
  source: AudioBufferSourceNode | null;
  /** ctx.currentTime when it started, and its length; null until the buffer is ready. */
  startedAt: number | null;
  duration: number | null;
  done: Promise<void>;
  finish: () => void;
  finished: boolean;
}
let current: Playing | null = null;

const srcOf = (id: string): string => `${import.meta.env.BASE_URL}tour/${id}.mp3`;

const warn = (id: string, why: string): void => {
  if (failed.has(id)) return;
  failed.add(id);
  console.warn(`Tour narration: clip "${id}" ${why}; the step goes on without it.`);
};

function context(): AudioContext | null {
  if (ctx !== null) return ctx;
  const C: Ctor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext;
  if (C === undefined) return null;
  try {
    ctx = new C();
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 1;
    out.connect(ctx.destination);
    // If the browser suspends it later (a policy, a device change), any key or click resumes it.
    const wake = (): void => {
      if (ctx !== null && ctx.state === 'suspended' && document.visibilityState !== 'hidden') void ctx.resume().catch(() => {});
    };
    window.addEventListener('pointerdown', wake, true);
    window.addEventListener('keydown', wake, true);
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Starts downloading every clip now (no audio yet): the landing page calls it, so the clips are on their way before the tour starts. */
export function preloadNarration(ids: readonly string[]): void {
  // One at a time, in the tour's order: on a slow connection the intro arrives first and each next clip before its step, rather than
  // all eleven sharing the line and arriving together at the end. A step that needs a clip not yet fetched asks for it at once.
  if (preloading) return;
  preloading = true;
  void ids.reduce<Promise<unknown>>((before, id) => before.then(() => fetchBytes(id).catch(() => {})), Promise.resolve());
}
let preloading = false;

function fetchBytes(id: string): Promise<ArrayBuffer> {
  const known = bytes.get(id);
  if (known !== undefined) return known;
  const p = fetch(srcOf(id)).then((r) => {
    if (!r.ok) throw new Error(`answered ${r.status}`);
    return r.arrayBuffer();
  });
  p.catch(() => bytes.delete(id)); // tried again later
  bytes.set(id, p);
  return p;
}

/**
 * Call inside the click that starts the tour: makes the narration's context run (the click allows it) and starts loading every clip.
 * A silent one-sample buffer is played as well, which some browsers need before they count the context as started by the user.
 */
export function unlockNarration(ids: readonly string[]): void {
  const c = context();
  if (c === null) {
    console.warn('Tour narration: this browser has no Web Audio; the tour runs with captions only.');
    return;
  }
  void c.resume().catch(() => {});
  try {
    const blip = c.createBufferSource();
    blip.buffer = c.createBuffer(1, 1, c.sampleRate);
    blip.connect(c.destination);
    blip.start();
  } catch {
    // nothing to unlock with: resume() above is the main thing
  }
  preloadNarration(ids);
  for (const id of ids) void bytes.get(id)?.then(() => load(id), () => {}); // decode each as it arrives
}

function load(id: string): Promise<AudioBuffer | null> {
  const known = buffers.get(id);
  if (known !== undefined) return known;
  const c = context();
  const p: Promise<AudioBuffer | null> =
    c === null
      ? Promise.resolve(null)
      : fetchBytes(id)
          .then((b) => c.decodeAudioData(b.slice(0))) // a copy: decodeAudioData detaches its buffer
          .catch((e: unknown) => {
            warn(id, `could not be loaded (${e instanceof Error ? e.message : String(e)})`);
            buffers.delete(id); // a later step (Back, Replay) tries again
            return null;
          });
  buffers.set(id, p);
  return p;
}

/** Starts a clip from its beginning, stopping the one playing. Its sound starts as soon as it is decoded (at once once preloaded). */
export function startClip(id: string): void {
  stopClip();
  let finish: () => void = () => {};
  const done = new Promise<void>((resolve) => (finish = resolve));
  let setStarted: (ok: boolean) => void = () => {};
  const started = new Promise<boolean>((resolve) => (setStarted = resolve));
  const playing: Playing = { id, started, setStarted, source: null, startedAt: null, duration: null, done, finished: false, finish: () => {} };
  playing.finish = () => {
    if (playing.finished) return;
    playing.finished = true;
    playing.setStarted(false);
    finish();
  };
  current = playing;
  void load(id).then((buffer) => {
    const c = ctx;
    if (current !== playing || playing.finished || out === null || c === null) return;
    if (buffer === null) return playing.finish(); // warned already
    if (c.state !== 'running') void c.resume().catch(() => {});
    try {
      const source = c.createBufferSource();
      source.buffer = buffer;
      source.connect(out);
      source.onended = () => playing.finish();
      source.start();
      playing.source = source;
      playing.startedAt = c.currentTime;
      playing.duration = buffer.duration;
      playing.setStarted(true);
    } catch (e) {
      warn(id, `could not be played (${e instanceof Error ? e.message : String(e)})`);
      playing.finish();
    }
  });
}

/** Whether this clip is the current one and not finished (loading counts: it is on its way). */
export const isClipPlaying = (id: string): boolean => current !== null && current.id === id && !current.finished;

/**
 * Resolves when the current clip has played to its end. The step waits for its clip to load (on a slow connection that can take a
 * while) and then for all of it to play; only if it has not started within LOAD_TIMEOUT_S, or fails, does the step go on with captions
 * only, for `captionsS` (its planned length), with a warning.
 */
export async function clipEnded(captionsS: number): Promise<void> {
  const playing = current;
  const wait = (s: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, s * 1000));
  if (playing === null) return wait(captionsS);
  const ok = await Promise.race([playing.started, wait(LOAD_TIMEOUT_S).then(() => false)]);
  if (current !== playing) return; // stopped meanwhile (Back, Next, Pause, Exit): the step is over anyway
  if (!ok) {
    warn(playing.id, `did not load within ${LOAD_TIMEOUT_S} s`);
    stopClip();
    return wait(captionsS);
  }
  // Played to its end; a margin past its length in case the browser never reports the end.
  await Promise.race([playing.done, wait((playing.duration ?? captionsS) + 2)]);
}

/** How far the current clip has played, 0 to 1, or null when it is not this clip or has not started. */
export function clipFraction(id: string): number | null {
  const p = current;
  if (p === null || p.id !== id || ctx === null || p.startedAt === null || p.duration === null || p.duration <= 0) return null;
  if (p.finished) return 1;
  return Math.min(1, Math.max(0, (ctx.currentTime - p.startedAt) / p.duration));
}

export function stopClip(): void {
  const p = current;
  current = null;
  if (p === null) return;
  try {
    p.source?.stop();
  } catch {
    // already stopped
  }
  p.finish();
}

/** The tour's Mute narration: the clips keep their timing (the captions follow), silent. */
export function setNarrationMuted(on: boolean): void {
  muted = on;
  if (out !== null && ctx !== null) out.gain.setValueAtTime(on ? 0 : 1, ctx.currentTime);
}

/** For the browser checks: the clip now, whether it is sounding, the context's state, and the clips that failed. */
export const narrationDebug = (): { id: string | null; playing: boolean; fraction: number | null; muted: boolean; state: string; failed: string[] } => ({
  id: current?.id ?? null,
  fraction: current === null ? null : clipFraction(current.id),
  playing: current !== null && current.source !== null && !current.finished,
  muted,
  state: ctx?.state ?? 'none',
  failed: [...failed],
});
