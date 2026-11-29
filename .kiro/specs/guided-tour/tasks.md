# Guided tour (narrated): tasks

Each task: commit, tick, a short report of what was verified. The human runs the narration script, installs, the full suites and deploys.

## Part 1: pure

- [x] 1. The script (`frontend/src/tour/script.ts`)
  - [x] 1.1 `Step`, `Action`, `TOUR_GRAVES`, the seven steps with their fixed paths and poses; the state machine (`next`, `back`, `pause`, `resume`, `cameraInput`, `exit`, `stepDone`); `plannedSeconds(manifest)` from the app's own constants.
  - [x] 1.2 **P1, P2, P3**: steps in order with narration and a clip each, no `analyser/src/bin.ts`, every action's grave in `TOUR_GRAVES`; any event sequence keeps the state valid; the planned total 110 to 150 s (against a fake manifest until the real one exists, then the committed one).
- [x] 2. Snapshot state for the tour's graves (`store/pr-store.ts`)
  - [x] 2.1 `stashPrs(paths)` / `restorePrs()`; the found-open records and the session's for those paths, and the tour's preview records dropped on restore.
  - [x] 2.2 **P5**: stash then restore gives back the session exactly; while stashed none of the paths has a record.
- [x] 3. The preview pull request
  - [x] 3.1 A `preview` record (number 0) whose stake reads "PR preview" (`markerGlyphs`, the marker atlas gains the letters); the panel says "Preview: no pull request opened".
  - [x] 3.2 **Examples**: the glyphs for a preview and for a number; the panel wording.

## Part 2: the narration audio

- [x] 4. `frontend/scripts/make-narration.ts`
  - [x] 4.1 Settings at the top; per-step hash; `--only`, `--force` (with confirmation alone), `--dry-run`; the OpenAI call through a passed-in client; MP3 duration from its frames; the manifest; the summary.
  - [x] 4.2 **P4** with a fake client: unchanged steps never sent; one changed step regenerates exactly that file; `--dry-run` sends nothing; the counts in the summary.
  - **Run (yours):** `cd frontend && npm run narration -- --dry-run` (OPENAI_API_KEY in the environment or `frontend/.env.local`), then without `--dry-run`; commit `public/tour/`.

## Part 3: the runner

- [x] 5. `frontend/src/tour/Tour.tsx`: `?tour` / `?tour=real`; Take the tour starts it; the actions against the app (boot, opening, pan, fly with the legend highlight, select, bury/resurrect in preview or real, result shot always, overview, end card); audio per step following the sound toggle; captions with the AI-voice note; the control bar and Esc; camera input pauses; panels reset at the end; snapshot state stashed at the start and restored at the end; reduced motion as cuts.
- [x] 6. The end card: "Repo In Peace", "Repo In Peace found its own dead code. Try it on yours.", the npx command, the live URL, the GitHub link, "Built with Kiro for Kiroween 2026: specs, steering, hooks, a custom agent and MCP."; Enter the graveyard and Replay tour.
- [ ] 6a. **Checkpoint (yours):** watch the whole tour locally in preview mode (`cd frontend && npm run dev`, http://localhost:5173/, Take the tour), with sound on and the opening move playing; say what to change before the browser checks.

## Part 3b: revisions after the first watch (requirements section 9)

- [x] R1. Per-step `instructions` in `narration.json`, used and hashed by the narration script (P4 covers a changed instruction).
- [x] R2. The new cracked line; "counted in days" moved to idea.
- [x] R3. The explore step: stats, list, search ("sky" → `sky-director.ts`), hover (`sky-director.test.ts`), collapse.
- [x] R4. The stones as four steps, each stone selected with its legend entry, the detail panel hidden meanwhile.
- [x] R5. Preview status line and PR link slot; with `?tour=real`, the link held 2.5 s.
- [x] R6. The narrower raised band with the controls below, rolling captions (`tour/captions.ts`), and `e2e/tour-layout.spec.ts`.
- [x] R7. Pause stops the camera.
- [ ] R8. **Yours:** regenerate the narration (dry run, the voice comparison on `intro`, then all), until `npx vitest run src/tour` passes (the committed clips match the narration, and the planned total is 1:50 to 2:30); then commit `public/tour/`.
- [ ] 6b. **Checkpoint (yours):** watch the revised tour again.

## Part 3c: audio and controls (requirements 1.4, 2b, 5.2 and 5.3 revised)

- [x] A1. Diagnosis: the clips were all deployed; under a click-per-sound autoplay policy (Brave) a step's `<audio>` play() stayed pending and the clip was silent. `src/tour/clips.test.ts`: every manifest entry is in `public/tour/` and, when built, in `dist/tour/`.
- [x] A2. Narration through Web Audio (`tour/audio.ts`): started in the Take the tour click, every clip loaded at the start, a failed clip warns and its step still runs. `e2e/tour-autoplay.spec.ts`.
- [x] A3. The speaker button and M are the night sounds only; Mute narration in the tour bar. The ambient engine resumes on the next click or key; a failed sound never throws.
- [x] A5. Slow connections: clips preloaded one by one from the landing page; a step waits for its clip to load and finish (25 s, then captions only). `e2e/tour-slow-network.spec.ts` (500 kbit/s, empty cache).
- [x] A4. The app's controls and their shortcuts are gone during the tour, back at the end card; Exit tour and Esc return to the landing page. `e2e/tour.spec.ts`.

## Part 4: checks and docs

- [ ] 7. **Browser checks** (`e2e/tour.spec.ts`, fake 1 s clips): end to end to the end card with captions equal to the source; no `POST /api/pr` in preview, "PR preview" on the stake; Exit and Esc stop it cleanly; a drag pauses and Resume continues; reduced motion completes; with `make-brand.mjs` showing an open pull request, the Bury step still starts on a standing stone and ends on the mound, and after Exit the open pull request shows again.
- [ ] 8. **Screenshots**: steps 3 (stones), 4 (cracked, panel), 5 (bury result), 6 (resurrect result) and the end card, at 1280 × 720.
- [ ] 9. Docs: `README.md` (Take the tour), `frontend/README.md` (the tour, the narration script), `docs/credits.md` (AI-generated narration voice, OpenAI), `docs/kiro-notes.md` (the spec).
- [ ] 10. **Yours:** generate the narration (task 4), run `npm test` and `npm run e2e`, record one run with `?tour=real`, deploy.
