import { useEffect, useRef, useState } from 'react';
import type { FlowState } from '../model/app-flow';
import { OPENING_DURATION_MS } from '../model/framing';
import { RISE_END_S } from '../model/pr-scene';
import { goTo, overview, panTo, showResult } from '../scene/api';
import { lastCameraInputAt } from '../scene/camera-input';
import { prSceneDebug } from '../scene/pr-overrides';
import { prefersReducedMotion } from '../scene/reduced-motion';
import { resetPanels, setPanelOpen } from '../store/panels-store';
import { FOUND_OPENED_AT, dropPr, getPrSession, graveKey, recordPr, restorePrs, setPrRequest, stashPrs, type PrRecord } from '../store/pr-store';
import { clearSelection, select } from '../store/selection-store';
import { getSound, subscribeSound } from '../store/sound-store';
import { clipEnded, isClipPlaying, setClipMuted, startClip, stopClip } from './audio';
import { EndCard } from './EndCard';
import { setLegendHighlight } from './legend-highlight';
import { BREATH_S, GRAVES, STEPS, TOUR_GRAVES, TOUR_GRAVEYARD, actionSeconds, captionOf, kindOf, panPose, startTour, tour, type Action, type Manifest, type TourEvent, type TourState } from './script';
import './tour.css';

export type TourMode = 'preview' | 'real';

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
export function Tour({ mode, nav, onExit }: { mode: TourMode; nav: TourNav; onExit: () => void }) {
  const [state, setState] = useState<{ t: TourState; run: number }>({ t: startTour(), run: 0 });
  const navRef = useRef(nav);
  navRef.current = nav;
  // How the current run was reached: `stepDone` continues from where the last step left the scene; anything else sets the step up.
  const cause = useRef<'start' | 'stepDone' | 'jump'>('start');
  const playingSince = useRef(performance.now());
  const sceneAt = useRef(nav.screen === 'scene' ? performance.now() : Number.NaN);
  const manifest = useRef<Manifest | null>(null);
  const made = useRef(new Map<string, PrRecord>()); // the Bury and Resurrect this tour made (real or preview), for Back and Next
  const [endCard, setEndCard] = useState(false);

  const send = (event: TourEvent): void =>
    setState((prev) => {
      const t = tour(prev.t, event);
      const restart = event === 'back' || event === 'next' || event === 'resume' || event === 'replay';
      if (t === prev.t && !restart) return prev;
      cause.current = event === 'stepDone' ? 'stepDone' : 'jump';
      return { t, run: restart ? prev.run + 1 : prev.run };
    });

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

  // Narration plays even when the app's sound is off at the start; turning sound off during the tour mutes it (captions go on).
  useEffect(() => {
    setClipMuted(false);
    return subscribeSound(() => setClipMuted(!getSound().on));
  }, []);

  // Esc exits, before the app's own Esc (which would close a panel).
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      send('exit');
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
  const showBand = state.t.phase !== 'ended';
  useEffect(() => {
    document.documentElement.classList.toggle('touring', showBand);
    return () => document.documentElement.classList.remove('touring');
  }, [showBand]);

  // Leaving the tour (Exit, or the app unmounting it): narration stops, the panels collapse, the live pull requests come back.
  useEffect(
    () => () => {
      stopClip();
      setLegendHighlight(null);
      restorePrs();
      clearSelection();
      resetPanels();
    },
    [],
  );

  useEffect(() => {
    if (phase === 'exited') onExit();
    if (phase === 'paused') stopClip();
    if (phase === 'ended') {
      setLegendHighlight(null);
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
      stashPrs(TOUR_GRAVES);
      setEndCard(false);
      setLegendHighlight(null);
      if (how !== 'stepDone') setUp(stepIndex, how === 'start');
      // The clip: the first one was started by the click; a step that is set up again plays its clip from the start.
      if (!(how === 'start' && isClipPlaying(step.id))) startClip(step.id);
      const clipS = manifest.current?.steps[step.id]?.seconds;
      const clip = clipEnded(clipS === undefined ? 30 : clipS + 2);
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

  /** Puts the scene in the state a step starts from (Back, Next, Resume): its selection, and the tour's pull requests so far. */
  function setUp(index: number, first: boolean): void {
    const at = (id: string): number => STEPS.findIndex((s) => s.id === id);
    const buried = index > at('bury');
    const risen = index > at('resurrect');
    restoreMade(GRAVES.bury, buried);
    restoreMade(GRAVES.ghost, risen);
    if (index === at('bury')) select({ kind: 'file', path: GRAVES.bury });
    else if (!first) clearSelection();
    if (navRef.current.screen === 'scene') {
      if (index === at('idea')) overview(true);
      if (index === at('bury')) goTo(GRAVES.bury, true);
    }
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
        // From wherever the app is (Back or Replay from the scene), through the landing page and the boot screen, to the digging.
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
        const noOpening = cut || (import.meta.env.DEV && window.__repoInPeaceNoOpening === true);
        const left = noOpening ? 0 : (sceneAt.current + OPENING_DURATION_MS - performance.now()) / 1000;
        return hold(Math.max(0, left), alive);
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

  /** Bury or Resurrect: a preview by default (no request leaves the page), or through the panel's own buttons with `?tour=real`. */
  async function act(action: 'bury' | 'resurrect', path: string, alive: () => boolean): Promise<boolean> {
    const kind = kindOf(path);
    const key = graveKey(kind, path);
    dropPr(kind, path);
    prSceneDebug.frames.delete(path);
    if (mode === 'real') {
      const verb = action === 'bury' ? 'Bury' : 'Resurrect';
      if (!(await waitFor(() => panelButton(verb) !== undefined, alive, 10))) return alive();
      panelButton(verb)!.click();
      if (!(await waitFor(() => panelButton('Open pull request') !== undefined, alive, 10))) return alive();
      if (!(await hold(1, alive))) return false;
      panelButton('Open pull request')!.click();
      // The request runs under the normal limits; an error stays on the panel and the tour moves on.
      await waitFor(() => getPrSession().prs.has(key) || getPrSession().requests.get(key)?.state === 'error', alive, 45);
    } else {
      setPrRequest(kind, path, { state: 'confirming' });
      if (!(await hold(1, alive))) return false;
      const requestedAt = performance.now();
      setPrRequest(kind, path, { state: 'opening', startedAt: requestedAt });
      if (!(await hold(0.7, alive))) return false;
      recordPr(kind, path, { action, number: 0, url: null, existing: false, fake: true, openedAt: performance.now(), requestedAt, preview: true });
    }
    if (!alive()) return false;
    const record = getPrSession().prs.get(key);
    if (record === undefined) return true;
    made.current.set(path, record);
    // Until the stake stands on its mound, or the new stone and its stake have formed.
    const done = (): boolean => {
      const f = prSceneDebug.frames.get(path);
      return f !== undefined && (f.kind === 'buried' ? f.stake >= 1 : f.solid >= 1);
    };
    return waitFor(done, alive, (action === 'bury' ? actionSeconds({ kind: 'bury', path }) : RISE_END_S) + 8);
  }

  const { t } = state;
  const ended = t.phase === 'ended';
  return (
    <>
      {endCard && <EndCard onEnter={() => send('exit')} onReplay={() => send('replay')} />}
      {!ended && (
        <div className="tour" role="region" aria-label="Guided tour">
          <p className="tour-caption" aria-live="polite">
            {captionOf(STEPS[t.step]!.id)}
          </p>
          <div className="tour-controls">
            {t.phase === 'paused' ? (
              <button type="button" className="tour-primary" onClick={() => send('resume')}>
                Resume tour
              </button>
            ) : (
              <button type="button" onClick={() => send('pause')}>
                Pause
              </button>
            )}
            <button type="button" onClick={() => send('back')} disabled={t.step === 0}>
              Back
            </button>
            <button type="button" onClick={() => send('next')} disabled={t.step >= STEPS.length - 1}>
              Next
            </button>
            <button type="button" onClick={() => send('exit')}>
              Exit tour
            </button>
            <span className="tour-progress" aria-live="polite">
              {t.step + 1} / {STEPS.length}
              {t.phase === 'paused' ? ' · paused' : ''}
              {mode === 'real' ? ' · real pull requests' : ''}
            </span>
            <span className="tour-note">Narration: AI-generated voice (OpenAI)</span>
          </div>
        </div>
      )}
    </>
  );
}
