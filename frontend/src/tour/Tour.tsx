import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { FlowState } from '../model/app-flow';
import { OPENING_DURATION_MS } from '../model/framing';
import { RISE_END_S } from '../model/pr-scene';
import { goTo, overview, panTo, screenBoxOf, showResult, stopCamera } from '../scene/api';
import { lastCameraInputAt } from '../scene/camera-input';
import { prSceneDebug } from '../scene/pr-overrides';
import { prefersReducedMotion } from '../scene/reduced-motion';
import { resetPanels, setPanelOpen } from '../store/panels-store';
import { FOUND_OPENED_AT, dropPr, getPrSession, graveKey, recordPr, restorePrs, setPrRequest, stashPrs, type PrRecord } from '../store/pr-store';
import { clearSelection, select } from '../store/selection-store';
import { clearHover, setHover, setPointer } from '../store/hover-store';
import { clipEnded, clipFraction, isClipPlaying, setNarrationMuted, startClip, stopClip } from './audio';
import { EndCard } from './EndCard';
import { setDetailHidden, setLegendHighlight } from './legend-highlight';
import { BREATH_S, GRAVES, SEARCH_LETTER_S, STEPS, TOUR_GRAVES, TOUR_GRAVEYARD, actionSeconds, captionChunks, captionOf, chunkAt, kindOf, panPose, startTour, tour, type Action, type Manifest, type TourEvent, type TourState } from './script';
import './tour.css';
import { getTouring, setTouring } from './touring';
import { shortcutFor } from '../model/shortcuts';
import { ownsKeys } from '../model/fly-controls';

import type { TourMode } from './mode';
export type { TourMode } from './mode';

/** What the tour needs from the app: the screen now, and the moves the landing page and boot screen make. */
export interface TourNav {
  screen: FlowState['screen'];
  /** The graveyard on screen, when it is a demo. */
  demo: string | null;
  toLanding: () => void;
  enter: () => void;
  choose: (name: string) => void;
}

/** The first clip, started in Take the tour's own click (tour/audio.ts). */
export const FIRST_STEP = STEPS[0]!.id;

/** How the boot screen lists the tour's graveyard. */
const TOUR_REPO_LABEL = 'repo-in-peace';

const sleep = (seconds: number): Promise<void> => new Promise((r) => window.setTimeout(r, seconds * 1000));
/** Checks `ok` every 50 ms until it holds (true) or the step is stopped or `timeoutS` passes (false). */
async function waitFor(ok: () => boolean, alive: () => boolean, timeoutS = 60): Promise<boolean> {
  const until = performance.now() + timeoutS * 1000;
  while (alive() && performance.now() < until) {
    if (ok()) return true;
    await sleep(0.05);
  }
  return false;
}
/** While the step is alive, waits `seconds`; false if it was stopped meanwhile. */
async function hold(seconds: number, alive: () => boolean): Promise<boolean> {
  await sleep(seconds);
  return alive();
}

/** The detail panel's button with this name (`?tour=real`: the tour presses Bury and confirms, as a visitor would). */
const panelButton = (name: string): HTMLButtonElement | undefined =>
  [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Selected grave"] button')].find((b) => b.textContent?.trim() === name && !b.disabled);

/**
 * The guided tour (guided-tour spec): runs the steps of `script.ts` against the app itself, plays each step's clip, shows its caption,
 * and offers Pause/Resume, Back, Next and Exit (Esc). Camera input pauses it; Resume starts the step again. Its graves start in their
 * snapshot state (pull requests stashed) and the live state comes back at the end or on Exit.
 */
export function Tour({ mode: asked, nav, onExit }: { mode: TourMode; nav: TourNav; onExit: (toLanding: boolean) => void }) {
  // Real pull requests from the tour only on the dev server (tour/mode.ts); in a production build this is always 'preview', and the
  // real-mode code below is dropped from the bundle.
  const mode: TourMode = import.meta.env.DEV ? asked : 'preview';
  const [state, setState] = useState<{ t: TourState; run: number }>({ t: startTour(), run: 0 });
  const navRef = useRef(nav);
  navRef.current = nav;
  // How the current run was reached: `stepDone` continues from where the last step left the scene; anything else sets the step up.
  const cause = useRef<'start' | 'stepDone' | 'jump' | 'replay'>('start');
  const playingSince = useRef(performance.now());
  const sceneAt = useRef(nav.screen === 'scene' ? performance.now() : Number.NaN);
  const manifest = useRef<Manifest | null>(null);
  const made = useRef(new Map<string, PrRecord>()); // the Bury and Resurrect this tour made (real or preview), for Back and Next
  const [endCard, setEndCard] = useState(false);
  /** A line under the caption: "Preview: no pull request opened" once a preview Bury or Resurrect is recorded. */
  const [status, setStatus] = useState<string | null>(null);
  const stepStartedAt = useRef(performance.now());

  // Next and Back are locked while the graveyard isn't open and settled (landing, boot, digging, the opening move), while a real pull
  // request is being opened, and while a step change is starting, so a step's actions never run before the scene exists and two steps
  // never run at once. Pause and Exit always work.
  const [openingDone, setOpeningDone] = useState(false);
  const [prBusy, setPrBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const changingRef = useRef(false);
  // Waiting for a real pull request: local real mode only, so in a production build this is false and its strings are not in the bundle.
  const busy = import.meta.env.DEV && prBusy;
  const locked = nav.screen !== 'scene' || !openingDone || busy || changing;
  const lockedRef = useRef(locked);
  lockedRef.current = locked;
  const lockReason = busy ? 'Wait for the pull request' : 'Wait for the graveyard to open';
  // Local real mode only (prBusy is never set in a production build): Pause and Exit wait for the pull request's result too.
  const prBusyRef = useRef(false);
  prBusyRef.current = busy;

  const send = (event: TourEvent): void => {
    if ((event === 'next' || event === 'back') && (lockedRef.current || changingRef.current)) return;
    if (event === 'next' || event === 'back') {
      changingRef.current = true; // until the new step has set itself up (the run below)
      setChanging(true);
    }
    setState((prev) => {
      const t = tour(prev.t, event);
      const restart = event === 'back' || event === 'next' || event === 'resume' || event === 'replay';
      if (t === prev.t && !restart) return prev;
      cause.current = event === 'stepDone' ? 'stepDone' : event === 'replay' ? 'replay' : 'jump';
      return { t, run: restart ? prev.run + 1 : prev.run };
    });
  };

  useEffect(() => {
    if (nav.screen === 'scene') sceneAt.current = performance.now();
  }, [nav.screen]);

  // The manifest gives each clip's length, so a clip that cannot play still lasts as long as it should.
  useEffect(() => {
    const controller = new AbortController();
    void fetch(`${import.meta.env.BASE_URL}tour/manifest.json`, { signal: controller.signal })
      .then((r) => (r.ok ? (r.json() as Promise<Manifest>) : null))
      .then((m) => (manifest.current = m))
      .catch(() => {});
    return () => controller.abort();
  }, []);

  // The narration has its own switch (Mute narration); the app's speaker button is the crickets and effects only (Req 5.2, revised).
  const [narrationMuted, setMuted] = useState(false);
  useEffect(() => setNarrationMuted(narrationMuted), [narrationMuted]);
  useEffect(() => () => setNarrationMuted(false), []);

  // Exit tour and Esc go back to the landing page; leaving another way (the end card's Enter the graveyard, the browser's Back) stays.
  const exitToLanding = useRef(false);
  const exitTour = (): void => {
    if (prBusyRef.current) return;
    exitToLanding.current = true;
    send('exit');
  };

  // Esc exits, before the app's own Esc (which would close a panel). While the tour runs, the app's shortcuts that could derail it
  // (Home and R reset the view, ? the help, / and Cmd/Ctrl+K the search) do nothing; flying keys still pause it, and M is the sound.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        exitTour();
        return;
      }
      if (!getTouring().on) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const shortcut = shortcutFor({ code: event.code, key: event.key, ctrlKey: event.ctrlKey, altKey: event.altKey, metaKey: event.metaKey, repeat: event.repeat, typing: ownsKeys(target) });
      if (shortcut === 'reset' || shortcut === 'help' || shortcut === 'search') {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  // The browser's Back or Forward leaves the tour (the app follows the address as usual). The tour's own moves push the address, which
  // fires no popstate.
  useEffect(() => {
    const onPop = (): void => send('exit');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Leaving the scene by the app's own way (← Graveyards) also ends the tour: past the intro, the tour only runs in the scene. (The
  // intro's own moves, from the landing page through the boot screen, are step 0.)
  const leftScene = state.t.step > 0 && nav.screen !== 'scene';
  useEffect(() => {
    if (leftScene) send('exit');
  }, [leftScene]);

  // Camera input from the user (a drag, a scroll, a fly key) pauses the tour.
  const phase = state.t.phase;
  useEffect(() => {
    if (phase !== 'playing') return;
    const timer = window.setInterval(() => {
      if (lastCameraInputAt() > playingSince.current) send('cameraInput');
    }, 100);
    return () => window.clearInterval(timer);
  }, [phase, state.run]);

  // While the tour runs, the scene stops above the caption band (tour.css).
  // The app's controls go while it does (tour/touring.ts); the search box shows for the step that types in it. Back at the end card.
  const showBand = state.t.phase !== 'ended';
  const searchStep = STEPS[state.t.step]!.actions.some((a) => a.kind === 'search');
  useEffect(() => {
    document.documentElement.classList.toggle('touring', showBand);
    // The controls are back as soon as the end card shows (its narration still plays under it).
    setTouring({ on: showBand && !endCard, search: searchStep });
  }, [showBand, searchStep, endCard]);
  useEffect(
    () => () => {
      document.documentElement.classList.remove('touring');
      setTouring({ on: false, search: false });
    },
    [],
  );

  // Leaving the tour (Exit, or the app unmounting it): narration stops, the panels collapse, the live pull requests come back.
  useEffect(
    () => () => {
      stopClip();
      stopCamera(); // the camera stays where it is
      setLegendHighlight(null);
      setDetailHidden(false);
      clearHover();
      restorePrs();
      clearSelection();
      resetPanels();
    },
    [],
  );

  useEffect(() => {
    if (phase === 'exited') onExit(exitToLanding.current);
    if (phase === 'paused') {
      stopClip();
      stopCamera(); // the pan or flight stops where it is
    }
    if (phase === 'ended') {
      setLegendHighlight(null);
      setDetailHidden(false);
      restorePrs();
    }
  }, [phase, onExit]);

  // Run the current step.
  const stepIndex = state.t.step;
  useEffect(() => {
    if (phase !== 'playing') return;
    let cancelled = false;
    const alive = (): boolean => !cancelled;
    const step = STEPS[stepIndex]!;
    const how = cause.current;
    playingSince.current = performance.now();
    const cut = prefersReducedMotion();

    const run = async (): Promise<boolean> => {
      // One tick first: a run cancelled at once (React's StrictMode runs effects twice in development) then does nothing at all, so the
      // address is pushed once.
      if (!(await hold(0, alive))) return false;
      setPrBusy(false);
      // The intro from the start (or Replay) goes through the boot screen and the opening move: locked until it has settled.
      if (stepIndex === 0 && (how === 'start' || how === 'replay')) setOpeningDone(false);
      introOverScene.current = stepIndex === 0 && how !== 'start' && how !== 'replay' && navRef.current.screen === 'scene';
      stashPrs(TOUR_GRAVES);
      setEndCard(false);
      setStatus(null);
      setLegendHighlight(null);
      clearHover();
      // Every step selects what it shows; the stones steps keep their detail panel hidden, so the legend stays beside the ring.
      setDetailHidden(step.actions.some((a) => a.kind === 'select' && a.panel === false));
      if (how !== 'start') clearSelection();
      if (how !== 'stepDone') setUp(stepIndex);
      stepStartedAt.current = performance.now();
      changingRef.current = false; // the new step is set up: Next and Back may move on again
      setChanging(false);
      // The clip: the first one was started by the click; a step that is set up again plays its clip from the start.
      if (!(how === 'start' && isClipPlaying(step.id))) startClip(step.id);
      const clipS = manifest.current?.steps[step.id]?.seconds;
      // The clip loads (it waits for a slow one) and plays to its end; one that never loads gives captions for its planned length.
      const clip = clipEnded(clipS ?? captionOf(step.id).split(/\s+/).length / 2.5);
      for (const action of step.actions) {
        if (!(await perform(action, alive, cut))) return false;
      }
      await clip;
      return hold(BREATH_S, alive);
    };
    void run().then((ok) => {
      if (ok && !cancelled) send('stepDone');
    });
    return () => {
      cancelled = true;
    };
    // `state.run` restarts the step (Back, Next, Resume, Replay) even when the step number is the same.
  }, [stepIndex, phase, state.run]);

  /** Back (or Resume) into the intro from the graveyard: its narration over the loaded scene, never the boot or digging screens again. */
  const introOverScene = useRef(false);

  /** Puts the scene in the state a step starts from (Back, Next, Resume): its selection, and the tour's pull requests so far. */
  function setUp(index: number): void {
    const at = (id: string): number => STEPS.findIndex((s) => s.id === id);
    restoreMade(GRAVES.bury, index > at('bury'));
    restoreMade(GRAVES.ghost, index > at('resurrect'));
    resetPanels();
    if (navRef.current.screen === 'scene' && index === at('idea')) overview(true);
  }
  /** A grave's Bury or Resurrect as it is before (`done` false) or after (`done` true) the tour's step, shown at its end. */
  function restoreMade(path: string, done: boolean): void {
    const kind = kindOf(path);
    dropPr(kind, path);
    if (!done) return;
    const action = kind === 'file' ? 'bury' : 'resurrect';
    const record = made.current.get(path) ?? { action, number: 0, url: null, existing: false, fake: true, openedAt: 0, preview: true as const };
    recordPr(kind, path, { ...record, openedAt: FOUND_OPENED_AT, found: true });
  }

  /** Does one action against the app; false when the step was stopped meanwhile. */
  async function perform(action: Action, alive: () => boolean, cut: boolean): Promise<boolean> {
    const n = navRef.current;
    switch (action.kind) {
      case 'boot': {
        // Back into the intro over the open graveyard: a cut to the establishing shot, no screens.
        if (introOverScene.current) {
          overview(true);
          return alive();
        }
        // Resumed while the graveyard is already loading: wait for it.
        if (n.screen === 'digging') return waitFor(() => navRef.current.screen === 'scene' && navRef.current.demo === TOUR_GRAVEYARD, alive);
        // From wherever the app is (Replay from the scene), through the landing page and the boot screen, to the digging.
        if (n.screen !== 'landing' && n.screen !== 'boot') {
          n.toLanding();
          if (!(await waitFor(() => navRef.current.screen === 'landing', alive))) return false;
        }
        if (navRef.current.screen === 'landing') navRef.current.enter();
        // The boot screen types its lines at its own pace; the tour waits for the demo list, lets it be read, then chooses.
        if (!(await waitFor(() => document.querySelector('[aria-label="Demo graveyards"]') !== null, alive))) return false;
        // The marker moves to Repo In Peace (the boot screen's focus is its marker), then it is chosen.
        const row = (): HTMLButtonElement | undefined =>
          [...document.querySelectorAll<HTMLButtonElement>('[aria-label="Demo graveyards"] button')].find((b) => b.querySelector('.terminal-choice-name')?.textContent === TOUR_REPO_LABEL);
        if (!(await hold(0.6, alive))) return false;
        row()?.focus();
        if (!(await hold(0.9, alive))) return false;
        navRef.current.choose(TOUR_GRAVEYARD);
        return waitFor(() => navRef.current.screen === 'scene' && navRef.current.demo === TOUR_GRAVEYARD, alive);
      }
      case 'opening': {
        const noOpening = cut || introOverScene.current || (import.meta.env.DEV && window.__repoInPeaceNoOpening === true);
        const left = noOpening ? 0 : (sceneAt.current + OPENING_DURATION_MS - performance.now()) / 1000;
        const ok = await hold(Math.max(0, left), alive);
        if (ok) setOpeningDone(true); // the graveyard is open and settled: Next and Back work from here
        return ok;
      }
      case 'pan':
        panTo(panPose, action.seconds, cut);
        return hold(action.seconds, alive);
      case 'fly':
        if (action.legend !== undefined) {
          setPanelOpen('legend', true);
          setLegendHighlight(action.legend);
        }
        goTo(action.path, cut);
        return hold(actionSeconds(action), alive);
      case 'select':
        select({ kind: kindOf(action.path), path: action.path });
        return alive();
      case 'panel':
        setPanelOpen(action.id, true);
        return alive();
      case 'search':
        return search(action.query, action.path, alive);
      case 'hover': {
        // The hover label, as if the pointer rested on the stone's top.
        const box = screenBoxOf(action.path);
        if (box !== null) setPointer((box.x0 + box.x1) / 2, box.y0 + (box.y1 - box.y0) * 0.3);
        setHover({ kind: kindOf(action.path), path: action.path });
        return alive();
      }
      case 'collapse':
        clearHover();
        clearSelection();
        setLegendHighlight(null);
        resetPanels();
        return alive();
      case 'bury':
      case 'resurrect':
        return act(action.kind, action.path, alive);
      case 'result':
        showResult(action.path, cut);
        return hold(actionSeconds(action), alive);
      case 'overview':
        setPanelOpen('legend', false);
        overview(cut);
        return hold(actionSeconds(action), alive);
      case 'endCard':
        setEndCard(true);
        return alive();
      case 'hold':
        return hold(action.seconds, alive);
    }
  }

  /** Types the query into the search box a letter at a time, then picks the result for `path`, as a visitor would. */
  async function search(query: string, path: string, alive: () => boolean): Promise<boolean> {
    const input = document.querySelector<HTMLInputElement>('input[aria-label="Search graves by file name or path"]');
    if (input === null) return hold(actionSeconds({ kind: 'search', query, path }), alive);
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    input.focus();
    for (let i = 1; i <= query.length; i++) {
      setValue.call(input, query.slice(0, i)); // React's own setter, so its onChange sees the letters
      input.dispatchEvent(new Event('input', { bubbles: true }));
      if (!(await hold(SEARCH_LETTER_S, alive))) return false;
    }
    if (!(await hold(0.8, alive))) return false;
    const option = document.getElementById(`search-${kindOf(path)}-${encodeURIComponent(path)}`);
    if (option !== null) option.click();
    else {
      input.blur();
      goTo(path, prefersReducedMotion());
    }
    return hold(1, alive);
  }

  /** `?tour=real`: Bury or Resurrect through the panel's own buttons, as a visitor would; resolves once the result shows (or on giving up). */
  async function openReal(action: 'bury' | 'resurrect', key: string, alive: () => boolean): Promise<boolean> {
    const verb = action === 'bury' ? 'Bury' : 'Resurrect';
    if (!(await waitFor(() => panelButton(verb) !== undefined, alive, 10))) return alive();
    panelButton(verb)!.click();
    if (!(await waitFor(() => panelButton('Open pull request') !== undefined, alive, 10))) return alive();
    if (!(await hold(1, alive))) return false;
    panelButton('Open pull request')!.click();
    // The request runs under the normal limits; an error stays on the panel and the tour moves on.
    await waitFor(() => getPrSession().prs.has(key) || getPrSession().requests.get(key)?.state === 'error', alive, 45);
    return alive();
  }

  /** Bury or Resurrect: a preview by default (no request leaves the page), or through the panel's own buttons with `?tour=real`. */
  async function act(action: 'bury' | 'resurrect', path: string, alive: () => boolean): Promise<boolean> {
    const kind = kindOf(path);
    const key = graveKey(kind, path);
    dropPr(kind, path);
    prSceneDebug.frames.delete(path);
    if (import.meta.env.DEV && mode === 'real') {
      // From confirming until the result shows, Next, Back, Pause and Exit wait (the request can't be called back).
      setPrBusy(true);
      try {
        if (!(await openReal(action, key, alive))) return false;
      } finally {
        setPrBusy(false);
      }
    } else {
      setPrRequest(kind, path, { state: 'confirming' });
      if (!(await hold(1, alive))) return false;
      const requestedAt = performance.now();
      setPrRequest(kind, path, { state: 'opening', startedAt: requestedAt });
      if (!(await hold(0.7, alive))) return false;
      recordPr(kind, path, { action, number: 0, url: null, existing: false, fake: true, openedAt: performance.now(), requestedAt, preview: true });
      setStatus('Preview: no pull request opened');
    }
    if (!alive()) return false;
    const record = getPrSession().prs.get(key);
    if (record === undefined) return true;
    made.current.set(path, record);
    // With a real pull request, its link shows in the panel for a moment before the tour moves on.
    const linkShownUntil = performance.now() + (import.meta.env.DEV && mode === 'real' ? 2500 : 0);
    // Until the stake stands on its mound, or the new stone and its stake have formed.
    const done = (): boolean => {
      const f = prSceneDebug.frames.get(path);
      return f !== undefined && (f.kind === 'buried' ? f.stake >= 1 : f.solid >= 1);
    };
    if (!(await waitFor(done, alive, (action === 'bury' ? actionSeconds({ kind: 'bury', path }) : RISE_END_S) + 8))) return false;
    return hold(Math.max(0, (linkShownUntil - performance.now()) / 1000), alive);
  }

  const { t } = state;
  const ended = t.phase === 'ended';
  const id = STEPS[t.step]!.id;
  const chunks = useMemo(() => captionChunks(captionOf(id)), [id]);
  const [chunk, setChunk] = useState(0);
  // The piece of the caption being spoken: from the clip's own position, or from the time since the step began (its length in the
  // manifest) when the clip is not playing.
  useEffect(() => {
    setChunk(0);
    if (phase !== 'playing') return;
    const timer = window.setInterval(() => {
      // No clip in the manifest yet: the words at 150 a minute.
      const seconds = manifest.current?.steps[id]?.seconds ?? captionOf(id).split(/\s+/).length / 2.5;
      // While its clip is still loading, the first piece; once it plays, the clip's own position; without a clip, the step's time.
      const fraction = clipFraction(id) ?? (isClipPlaying(id) ? 0 : seconds ? (performance.now() - stepStartedAt.current) / 1000 / seconds : 0);
      setChunk(chunkAt(chunks, Math.min(1, fraction)));
    }, 100);
    return () => window.clearInterval(timer);
  }, [id, chunks, phase, state.run]);

  // The band and its controls, measured: --tour-strip is the height they take from the bottom (tour.css), whatever the text and size.
  const tourBox = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = tourBox.current;
    if (!el) return;
    const set = (): void => {
      const r = el.getBoundingClientRect();
      document.documentElement.style.setProperty('--tour-strip', `${Math.ceil(window.innerHeight - r.top + 6)}px`);
    };
    set();
    const observer = new ResizeObserver(set);
    observer.observe(el);
    window.addEventListener('resize', set);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', set);
      document.documentElement.style.removeProperty('--tour-strip');
    };
  }, [ended]);

  return (
    <>
      {endCard && <EndCard onEnter={() => send('exit')} onReplay={() => send('replay')} />}
      {!ended && (
        <div ref={tourBox} className="tour" role="region" aria-label="Guided tour">
          <div className="tour-band">
            <p className="tour-caption" aria-live="polite" data-step={id} data-chunk={chunk}>
              {chunks[chunk]}
            </p>
            {status !== null && <p className="tour-status">{status}</p>}
            <p className="tour-note">Narration: AI-generated voice (OpenAI)</p>
          </div>
          <div className="tour-controls">
            {t.phase === 'paused' ? (
              <TourButton label="Resume tour" icon="▶" className="tour-primary" onClick={() => send('resume')} />
            ) : (
              <TourButton label="Pause" icon="⏸" onClick={() => send('pause')} disabled={busy} title={busy ? 'Wait for the pull request' : undefined} />
            )}
            <TourButton label="Back" icon="⏮" onClick={() => send('back')} disabled={t.step === 0 || locked} title={locked ? lockReason : undefined} />
            <TourButton label="Next" icon="⏭" onClick={() => send('next')} disabled={t.step >= STEPS.length - 1 || locked} title={locked ? lockReason : undefined} />
            <TourButton label={narrationMuted ? 'Unmute narration' : 'Mute narration'} icon={narrationMuted ? '🔇' : '🗣'} pressed={narrationMuted} onClick={() => setMuted((m) => !m)} />
            <TourButton label="Exit tour" icon="✕" onClick={exitTour} disabled={busy} title={busy ? 'Wait for the pull request' : undefined} />
            <span className="tour-progress" aria-live="polite">
              {t.step + 1} / {STEPS.length}
              {/* The details drop first when space is tight (tour.css): "3 / 11" stays. */}
              <span className="tour-progress-more">
                {t.phase === 'paused' ? ' · paused' : ''}
                {import.meta.env.DEV && mode === 'real' ? ' · real pull requests' : ''}
              </span>
            </span>
          </div>
        </div>
      )}
    </>
  );
}

/** A tour bar button: its label, or on a narrow window its icon alone (tour.css), always with the label as its name and tooltip. */
function TourButton({ label, icon, onClick, disabled, pressed, className, title }: { label: string; icon: string; onClick: () => void; disabled?: boolean; pressed?: boolean; className?: string; title?: string }) {
  return (
    <button type="button" className={className} aria-label={label} title={title ?? label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      <span className="btn-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="btn-label">{label}</span>
    </button>
  );
}
