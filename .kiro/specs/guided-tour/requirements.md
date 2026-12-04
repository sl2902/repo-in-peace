# Guided tour (narrated): requirements

The landing page's **Take the tour** starts a narrated tour that drives the app by itself: it chooses a demo, flies the camera, opens panels, and plays a Bury and a Resurrect, with pre-recorded narration and captions. It runs the same way every time, so one run can be screen-recorded as the demo video. Target length about 2:15.

## Glossary
- **Step**: one row of the tour table: an on-screen action and one narration clip. A step ends when both have finished.
- **Narration source**: one file holding every step's caption text, pronunciation hints and optional voice override. It feeds both the audio script and the captions.
- **Manifest**: `frontend/public/tour/manifest.json`, written by the script: each step's audio file, duration and input hash.
- **Preview**: a Bury or Resurrect that plays its animations and sounds but opens no pull request.

## 1. Starting and ending
1. Take the tour SHALL start the tour from the landing page. Starting it SHALL count as the user action that allows audio.
2. The tour SHALL run its steps in order (section 3). The result shot (scene/ResultShot.tsx) SHALL always play in the tour, whatever the camera did. Each step SHALL move on only when both its narration and its on-screen action have finished.
3. At the end it SHALL show an end card over the scene: "Repo In Peace", "Repo In Peace found its own dead code. Try it on yours.", the command `npx repo-in-peace path/to/your-repo --out your-repo.graveyard.json`, the live URL, the GitHub repo link, and "Built with Kiro for Kiroween 2026: specs, steering, hooks, a custom agent and MCP.", with **Enter the graveyard** and **Replay tour** buttons.
4. Exit (a button, or Esc) SHALL stop the tour at once and return to the landing page: narration stops, captions and tour controls go, the tour's pull request previews are undone and the live state is restored. (Revised: it used to leave the app where it was.) The end card's **Enter the graveyard** stays in the graveyard instead.

## 2. Controls
1. Pause/Resume, Back, Next and Exit tour SHALL be on screen and reachable by keyboard.
2. Back and Next SHALL go to the start of the previous or next step, with the scene put in that step's starting state.
3. Any camera input from the user (drag, scroll, a flying key) SHALL pause the tour and show **Resume tour**. Resume continues the current step from its start.

## 2b. The app's controls during the tour
1. While the tour runs, the controls a viewer could use to derail it SHALL not be in the page: ← Graveyards, Reset view, the controls help (?), the panel headers' toggles (stats, list, legend) and the search box. Their shortcuts (Home, R, ?, /, Cmd/Ctrl+K) SHALL do nothing.
2. The tour still opens panels itself when a step needs them (an open panel shows its title, not a button), and shows the search box for the step that types in it.
3. The speaker button and the tour bar (Pause, Back, Next, Mute narration, Exit tour) stay; Esc exits; a camera drag still pauses the tour.
4. Exit tour, and the end card, SHALL restore every control.

## 3. The steps
The tour runs in one graveyard, `demo.repoinpeace` (Repo In Peace itself, at snapshot `356ede6`); oikos_ledger and spatialql stay on the boot screen. Seven steps (eleven after the revisions, section 9), each with its narration in `frontend/src/tour/narration.json`:
1. **intro:** landing → boot screen typing → repo-in-peace chosen → digging screen → the opening camera rise, with the witch crossing the moon.
2. **idea:** a slow pan across the graveyard.
3. **stones:** fly to a clean stone (`frontend/src/ui/Landing.tsx`, fresh), a mossy one (`frontend/src/model/witch.ts`, stale), a leaning overgrown one (`frontend/src/model/layout.ts`, ancient), then a candle (`frontend/src/App.tsx`, hot: 17 commits in 30 days), each with its legend entry highlighted.
4. **cracked:** fly to `frontend/scripts/make-brand.mjs` (unused, nothing imports it; there is no chain of dead files in this graveyard), highlight its legend entry, select it: the detail panel shows "Unused: nothing in the project imports it (Knip)" and its eulogy.
5. **bury:** Bury, confirmed: the gravedigger digs, the stone sinks, the mound and stake appear, and the result shot shows them.
6. **resurrect:** fly to the ghost `frontend/src/ui/useGraveyardLoad.ts`, Resurrect: it shivers, rises screaming, the new stone forms, and the result shot shows it.
7. **end:** back to the overview; the end card.

The tour SHALL never visit, select or act on `analyser/src/bin.ts` (the npx entry; it was a known Knip miss, shown cracked, until the per-folder Knip config fixed it, and the tour still leaves it alone).

## 4. Bury and Resurrect in the tour
0. During the tour its graves SHALL start in their snapshot state, ignoring any open pull request (found on load, or opened earlier in the session); the live state SHALL be shown again when the tour ends or is exited.
1. By default both SHALL be previews: the animations and sounds play, no request reaches the PR function, and the stake reads "PR preview".
2. With `?tour=real` in the address, both SHALL open real pull requests through the normal flow and its limits, **on the local dev server only** (for recording the demo video). A production build SHALL ignore `?tour=real` and always run the preview, with no request to the PR function from the tour and no real-mode text in the bundle; visitors open pull requests with the app's own Bury and Resurrect buttons. In local real mode, Next, Back, Pause and Exit wait from the confirmation until the result shows. (Revised.)
3. The narration SHALL describe the real behaviour either way.

## 5. Narration, captions and sound
1. A caption band at the bottom SHALL show each step's narration text from the narration source, readable at 1280 × 720, with a permanent note: "Narration: AI-generated voice (OpenAI)".
2. Narration SHALL play whatever the app's sound toggle says, at the start and throughout: the speaker button and M control the ambient and effect sounds only, everywhere. The tour's Pause stops the narration, and its **Mute narration** button silences it (the captions continue). (Revised: turning sound off used to mute the narration too.) The narration SHALL play through Web Audio, started in the Take the tour click and with every clip loaded at the start, so a browser that asks for a click per sound (Brave) still plays every clip; the clips are downloaded only for the tour: from the Take the tour click (or on the landing page when the address has `?tour`), one at a time in the tour's order; a normal visit (landing, boot, digging, scenes) fetches no tour audio. Each step waits for its clip to load and play to its end; a clip that has not loaded within 25 s, or fails, is skipped with a console warning, and its step runs with captions for its planned length.
3. Ambient and effect sounds SHALL follow the normal toggle. If the browser suspends or blocks their audio, the next click or key resumes it; a failed or blocked sound SHALL never stop the narration or the tour.
4. The deployed site SHALL never call OpenAI; no key SHALL be in the browser or the repository.

## 6. The narration script (`scripts/`, run by the user)
1. It SHALL read the narration source, call OpenAI text to speech with `OPENAI_API_KEY` from the environment, and write one audio file per step to `frontend/public/tour/`, and the manifest.
2. The voice, model, speed and voice instructions SHALL be settings at the top of the script; a step MAY override the voice in the narration source.
3. The manifest SHALL store, per step, a hash of everything that affects its audio (text, voice, model, speed, instructions).
4. A normal run SHALL generate only steps whose hash changed or whose file is missing. `--only <step>` (repeatable) SHALL limit the run to those steps; `--force --only <step>` regenerates them even if unchanged; `--force` alone regenerates all, after asking for confirmation. `--dry-run` SHALL list what would be generated and the characters to be sent, and call nothing.
5. Every run SHALL end with a summary: generated, skipped, characters sent.

## 7. Determinism and reduced motion
1. The tour SHALL use the same camera paths, choices and timings on every run (no randomness, no dependence on load time beyond waiting for its own steps).
2. Under reduced motion, flights SHALL be camera cuts and animations instant changes; narration and captions as normal, and the tour SHALL still complete.

## 8. Tests
1. A pure tour model: steps in order, each with a caption and a manifest clip; Back, Next, Pause, Resume and Exit always valid from any state; the planned total between 1:50 and 2:30.
2. The script's regeneration logic, with a fake API client: unchanged steps are never sent; a changed step regenerates exactly that file; `--dry-run` sends nothing.
3. Browser checks with short fake audio clips: the whole tour runs to the end card; in preview mode no request reaches `POST /api/pr`; Exit and Esc stop it cleanly; a camera drag pauses it; captions match the source; under reduced motion it completes.
4. Screenshots of steps 3, 5, 6, 7 and the end card.

## 9. Revisions after the first watch
1. **Delivery:** each step MAY carry its own voice `instructions` in the narration source (hashed with the rest, so only changed steps regenerate): intro hushed and eerie; idea warm and curious; the stones a playful guide; cracked grave and a little ominous; bury dry humour; resurrect building to a thrill; end warm and inviting. Every line stays clear.
2. **Cracked line:** "A cracked stone with RIP carved on it is dead code: no other file in the project uses it."
3. **Explore step** (after cracked, about 12 to 15 s): the stats panel, then the list (sorted by decay), then a search typed letter by letter whose result is picked, then a stone's hover line; the panels collapse after.
4. **Stones in sync:** four steps (`stones-fresh`, `stones-stale`, `stones-ancient`, `stones-hot`), one clip each, so each flight starts with its sentence; each stone is selected (the ring) with its legend entry marked, its detail panel hidden so the legend stays open. The "counted in days" sentence moves to the end of idea.
5. **Preview Bury and Resurrect:** a status line under the caption says "Preview: no pull request opened", and the panel shows a slot where the pull request's link would be. The stake keeps "PR preview" (a 31-character line does not fit the plaque). With `?tour=real`, the real link shows in the panel for at least 2.5 s before the tour moves on.
6. **Captions and controls:** the band is at most 60% of the width (less on small screens, to clear the side panels), centred and raised off the bottom edge, with the tour's controls centred directly below it. Captions roll: whole sentences, at most two lines at a time, timed by the clip's position. A browser check at 1280 × 720 and 1920 × 1080 asserts that the band covers no button and no open panel, that every caption piece fits, and that the scene stops above it.
7. **Pause** also stops the camera (a pan or flight stops where it is); Exit leaves the camera where it is.

## Out of scope
- Narration in other languages; a tour of a file opened from disk; live text to speech.

## Decisions (answered)
1. **The year** is 1993, in the narration and on the logo (`INSCRIPTION` in `make-brand.mjs`).
2. **One graveyard**, repo-in-peace itself, for both Bury and Resurrect; no demo switch (so no Back/Next across demos).
3. **The thresholds** stay 1 and 3 days; the narration of step 3 says why ("only a week old, so the ages are counted in days").
4. **Voice:** `gpt-4o-mini-tts`, voice `shimmer`, speed 1.0, instructions "A calm, low storyteller telling a ghost story around a campfire. Unhurried, warm, with a hint of mischief and short dramatic pauses. Always clear and easy to understand." (the campfire storyteller); chosen by ear.
5. **Audio:** MP3, one per step.
6. **Length:** the planned total SHALL be 1:50 to 2:30 (the video's limit is 3 minutes; 1:50 is the floor, changed from 2:00 once the real clips measured 118.6 s); outside it a test fails and the text is changed (no stretching of pauses).
