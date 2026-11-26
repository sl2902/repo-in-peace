# Guided tour (narrated): design

## Shape

```
frontend/src/tour/narration.json   the words: one entry per step (spoken text, caption, optional voice)
frontend/src/tour/script.ts        pure: the steps (id, actions, the graves), the state machine, the planned timing
frontend/src/tour/Tour.tsx         runs the script against the app: camera, panels, PrAction, audio, captions, controls
frontend/public/tour/              <id>.mp3 per step, and manifest.json (duration and input hash per step)
frontend/scripts/make-narration.ts  writes the audio and the manifest, OpenAI TTS, run by hand
```

The tour is a mode of the app, not a page: `?tour` (and `?tour=real`) opens it from the landing page's Take the tour, so it can be linked and reloaded. Everything it does goes through the app's own paths (the flow events, `select`, `flyTo`, `showResult`, the panel store, PrAction's confirm), so it shows the real app, not a copy.

## The script (`tour/script.ts`, pure)

```ts
type Action =
  | { kind: 'boot' }                                   // landing → boot (typing at its normal pace) → choose demo.repoinpeace → digging
  | { kind: 'opening' }                                // wait for the opening rise to end
  | { kind: 'pan'; to: CameraPose; seconds: number }   // a slow, eased camera move
  | { kind: 'fly'; path: string; legend?: FactId }     // flyTo, and highlight that legend entry while there
  | { kind: 'select'; path: string }                   // opens the detail panel
  | { kind: 'bury'; path: string } | { kind: 'resurrect'; path: string }  // press, confirm; preview or real
  | { kind: 'result'; path: string }                   // showResult (always: the tour's own call)
  | { kind: 'overview' } | { kind: 'endCard' }
  | { kind: 'hold'; seconds: number };
interface Step { id: string; actions: Action[] }       // id matches narration.json
```

The seven steps of the requirements, with fixed paths: `Landing.tsx`, `witch.ts`, `layout.ts`, `App.tsx`, `make-brand.mjs`, `useGraveyardLoad.ts`. A step's actions run one after another; the step ends when its last action has finished and its narration has played (`max`), plus a 0.6 s breath.

**State machine:** `{ step, phase: 'playing' | 'paused' | 'ended' | 'exited' }` with `next`, `back`, `pause`, `resume`, `cameraInput` (pauses), `exit`, `stepDone`. Pure and total: every event is valid from every state (an event that doesn't apply leaves the state as it is). Back and Next go to the start of a step; each step has a `setUp` that puts the scene in that step's starting state (selection, panels, the session's pull requests: Back over Bury clears the preview mound).

**Planned timing:** `plannedSeconds(manifest)` = per step `max(clip duration, action duration) + breath`, with the actions' durations from the app's own constants (flight 1 s, the gravedigger's minimum sequence, the rise's `RISE_END_S`, the opening's 3.6 s, the boot's typing). A test asserts 110 to 150 s for the committed manifest.

## Running it (`tour/Tour.tsx`)

- Mounted over the scene when `?tour` is set; starts from the landing page by pushing `?tour` and sending `enter`, then choosing the demo as the boot screen does.
- **Audio:** an `<audio>` element per step (`/tour/<id>.mp3`), started by the tour, so Take the tour's click is the user action that allows it. Its volume follows the sound toggle: off mutes it (captions go on). The toggle's state is unchanged by the tour.
- **Captions:** a band at the bottom with the step's caption (or text), and the note "Narration: AI-generated voice (OpenAI)". 1.25 rem on a dark band, AA contrast.
- **Controls:** a small bar above the captions: Pause/Resume, Back, Next, Exit (Esc). Camera input (the same drag, scroll and fly-key signals the result shot uses, `scene/camera-input.ts`) pauses and shows Resume tour.
- **Panels:** the tour opens the legend and the detail panel as its steps need, through the panel store, and calls `resetPanels()` at the end and on Exit.
- **Preview Bury and Resurrect:** in preview mode the tour does not call PrAction's `open`. It records a session pull request itself (`recordPr` with `fake: true`, `preview: true`, number 0), so every animation, sound and the result shot run as for a real one, and the stake's plaque reads "PR preview" (`markerGlyphs` gains the letters). No request reaches `/api/pr`. With `?tour=real`, the tour presses Bury/Resurrect and confirms through PrAction, so a real pull request opens under the normal limits.
- **Snapshot state, not live state:** the tour must not depend on what pull requests are open. When it starts, it takes every pull request record of its graves out of the session (`stashPrs(paths)` in `store/pr-store.ts`: the found-open overlay and any of this session's), so `make-brand.mjs` stands and `useGraveyardLoad.ts` floats as the data file says, whatever a judge or a `?tour=real` recording did before. The graves are those the script names (`TOUR_GRAVES`, the six above). When the tour ends or is exited, its own preview records are dropped and the stashed ones put back (`restorePrs`), so the scene shows the live state again. In `?tour=real` mode, a Bury on a grave whose pull request is still open on GitHub returns that pull request ("already open"), and the animation runs as for a new one.
- **Implementation notes (task 5):** the tour is mounted in `App` beside the screens, so it lasts from the landing page to the end card. The mode comes from the landing page's address (`?tour=real`, else preview); during the tour the address is the app's own (`?boot`, `?graveyard=`), so a reload, or the browser's Back or Forward, leaves the tour. Back to the intro (and Replay) goes through the landing page and the boot screen again, the intro's real starting state. The caption band has a fixed height and the scene stops above it while the tour runs (`html.touring`), so every shot, the result shot too, frames what is seen. The boot step moves the boot screen's marker to repo-in-peace before choosing it. The idea step's pan is a 12 s flight (`startFlight` takes a duration) to `panPose`, the overview turned 32° about its look-at point. Each run waits one tick first, so a run cancelled at once (StrictMode) does nothing.
- **Reduced motion:** flights and the pan become cuts (`jump`), the animations end at once as they already do; the steps then last as long as their narration.
- **Determinism:** fixed paths and poses, no randomness in the tour; the scene's own random parts (the witch's schedule, owl) are seeded already. The opening rise and the boot typing run at their fixed pace.

## The narration script (`frontend/scripts/make-narration.ts`)

- Settings at the top: `MODEL = 'gpt-4o-mini-tts'`, `VOICE = 'shimmer'`, `SPEED = 1.0`, `INSTRUCTIONS = 'A calm, low storyteller telling a ghost story around a campfire. Unhurried, warm, with a hint of mischief and short dramatic pauses. Always clear and easy to understand.'`, `FORMAT = 'mp3'`.
- For each step: `hash = sha256(JSON of { text, voice, model, speed, instructions, format })`. Generate when the manifest's hash differs or the file is missing; `--only <id>` (repeatable) limits the run; `--force` with `--only` regenerates those; `--force` alone asks "Regenerate all N steps (C characters)? [y/N]". `--dry-run` lists and counts, and calls nothing. `--speed <0.25–4>` regenerates every clip at that speed and saves it in the manifest (`speed`), so later runs keep it; with `--only` it is refused unless the run is a `--voice` take, so the tour never mixes speeds. Takes are named `<id>.<voice>.<speed>x.mp3`.
- Calls `POST https://api.openai.com/v1/audio/speech` with `OPENAI_API_KEY` from the environment (refuses to run without it, except `--dry-run`). Writes `<id>.mp3`, reads its duration (an MP3 frame parser, no dependency), and the manifest `{ steps: { id: { file, seconds, hash } } }`, keys sorted.
- The API client is passed in, so the test uses a fake one: unchanged steps are never sent; a changed step regenerates exactly its file; `--dry-run` sends nothing; the summary counts are right.

## Files

| File | |
| --- | --- |
| `frontend/src/tour/narration.json` | the words (written) |
| `frontend/src/tour/script.ts`, `script.test.ts` | the steps, state machine, timing; property tests |
| `frontend/src/tour/Tour.tsx`, `index.css` | the runner, captions, controls |
| `frontend/src/ui/Landing.tsx` | Take the tour starts it |
| `frontend/src/store/pr-store.ts`, `model/pr-scene.ts`, `scene/pr-marker-atlas.ts` | the preview pull request and "PR preview" |
| `frontend/scripts/make-narration.ts`, `make-narration.test.ts` | the audio, with a fake client |
| `frontend/public/tour/` | the audio and manifest (generated by the user) |
| `frontend/e2e/tour.spec.ts` | the browser checks, with short fake clips |

## Correctness properties

| # | Property |
| --- | --- |
| P1 | Steps in order; every step has narration and a manifest clip; no step visits `analyser/src/bin.ts`; every grave an action names is in `TOUR_GRAVES` |
| P5 | `stashPrs` then `restorePrs` gives back the session exactly as it was, for any session and any set of paths; while stashed, none of those paths has a record |
| P2 | For any sequence of events, the state machine stays valid: step in range, Exit always ends it, Pause then Resume returns to playing, Back at step 0 and Next at the end are no-ops |
| P3 | The planned total is 110 to 150 s for the committed manifest |
| P4 | The narration script regenerates exactly the steps whose hash changed or whose file is missing (fake client) |

## Browser checks (`e2e/tour.spec.ts`, fake 1 s clips through a route)

- The whole tour runs to the end card; captions equal the narration source, step by step.
- Preview mode: no `POST /api/pr` at all (network assertion); the stake reads "PR preview".
- Exit and Esc stop it at once (no audio playing, no captions, panels collapsed).
- A camera drag pauses it; Resume continues.
- Under reduced motion it completes.
- With `make-brand.mjs` already showing an open pull request (the open list answers with one), the tour's Bury step still starts on a standing stone, runs the gravedigger, ends on the mound; after Exit the live open pull request is shown again.
- Screenshots: steps 3, 4, 5, 6 and the end card.

## For the user

- Generate the narration: `cd frontend && npm run narration -- --dry-run` (OPENAI_API_KEY in the environment or `frontend/.env.local`), then without `--dry-run`.
- Deploy: `git push && vercel --prod` (with `RIP_DEMOS` holding `demo.repoinpeace`).
