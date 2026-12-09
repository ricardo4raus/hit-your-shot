# Status

Where the project stands and what comes next. Updated 2026-12-09.

## Done

- Design: game design (all items decided), design rules, analysis, decision log, shared-code plan.
- Repository: CI (private data scan, markdown lint, typecheck, tests), ruleset on `main`, PR template, noreply identity. 294 tests in
  total (`npm test`, 2026-12-08).
- Engine (pure TypeScript, unit-tested): third-person world (depth, height, lateral), yaw aim with a solved pitch, a cone spread, a sliding
  hoop as a ring with a backboard, side walls, convergent limbs, procedural limbs, upgrades, balls, characters, trophies and mastery, live
  round scheduling with a per-tick cap, income estimate that tracks the target, offline earnings, versioned save, ads rules.
- App shell: zustand store with the 30 Hz round clock, services with Expo Go fakes, UI kit from the design rules, full-screen Skia play
  field seen from behind the character with UI-thread ball playback in depth groups, upgrade cards that leave during a round, the play
  button with the last result above the cards, shop sheet, offline panel, settings.
- Simulator (`npm run simulate`): a bot on the real engine with the yaw aim, pacing report, pacing test in CI. Balance tuned on the
  third-person engine (2026-11-16): first upgrade after round 1, ball swap at 4 min, second limb at 15 min, third at 26 min, second
  sport at 66 min. See `docs/pacing-report.md`.
- Character rig (`src/features/play/rig.ts`, 24 tests): skeleton with two-bone IK for legs and any number of arms, the shot cycle
  (dip, rise, flick, follow-through, return) per arm on its own fire schedule, squeezed at high fire rates, knees following the deepest
  dip, breath when idle, the ball in the hands until the release.
- Screenshot tool (`npm run screenshot`): exports the web build, opens it in headless Chrome at phone size and writes PNGs of idle,
  aiming, the first shots, mid-round and the result. The lead now sees the game before the owner does. The web build runs the real app
  (CanvasKit for Skia, localStorage for the save).
- Hit feedback (2026-11-19): net swish, rim ring and the money counter's pop. Money everywhere as an icon plus digits (the green coin until
  2026-12-08, green banknotes since).
- **Visual overhaul (2026-11-22, `docs/decisions.md`):** "polished arcade" art direction. The play field is split into layer files
  (`src/features/play/layers/`), one owner each. Full arena, stadium and course; hoop, goal and hole redrawn; character in a shaded
  basketball kit with squash and stretch; balls with tones, seams, trails and fire on streaks; flowing-dot aim guide; hit flash,
  sparks, confetti, popup words, streak shake (no rising coin); 3D UI with Lilita labels, navy tray, new card icons; telephoto camera.
- **Ad offers (2026-11-22, `docs/decisions.md`):** offer cards pop in on the left between rounds and stack from the top; each ad adds
  10 minutes of ×2 income up to 2 hours, with a countdown pill; the offline double waits there too. The ×2 button by the play button is
  gone, and the play button grows with "PLAY AGAIN". Save version 2.
- **Sound (2026-11-22):** 10 synthesized effects (`npm run sfx` writes `assets/sfx/`), expo-audio service with player pools and rate
  limits, sounds timed to the balls on screen (`src/features/play/useShotSounds.ts`), crowd cheer on streaks.
- **Test tools (2026-12-08):** the simulator checks every round and spend for broken rules; development builds have a test panel in
  Settings (instant round, the bot playing 10 to 1000 rounds, added money). See `docs/dev-notes.md` "Test panel".
- **Money icon and round result (2026-12-08):** money is shown with two green banknotes instead of the coin (owner). The round
  result no longer stretches on Android, where its pill grew to the full group height and pushed the commentator's caption behind the
  play button.
- **Money box (2026-12-09):** the money counter sits top left in a dark navy box attached to the left edge of the screen instead of a
  floating pill (owner), so the white digits read better.
- **Testing on the PC (2026-12-08):** `npm run pc` runs the game in an iPhone-sized Android emulator with Expo Go, or in the browser
  with `--web`. See `docs/dev-notes.md`. The visual overhaul was reviewed before merging; the fixes are in `docs/decisions.md`.
- Phone tests: 2026-11-15 (aiming and shooting work; balls were invisible, fixed), 2026-11-16 morning (balls visible; the owner asked
  for the third-person view and the new round flow, both built the same day), 2026-11-16 afternoon (third-person works; basket too hard
  to hit, aim line wanted as the flight arc; both done).

## Not yet done

- **The portal round (owner, 2026-12-09; `docs/game-design.md`):** a still basket, a 3-second shoot without aiming, the basket as
  a portal, a catch scene with combos. Part 1 (engine, store, simulator; catch off) in PR 35. Proposed order, one pull request each. `main` stays playable and CI green
  throughout: the catch is behind `catch.enabled` in `balance.json` and the old numbers stay until step 3.
  1. Engine: the sideways crossing point in the shot result, a target that can stand still, `shootSeconds`, a catch module (drop
     schedule with the 4-second squeeze, combo, bonus) with tests; `docs/architecture.md` updated to the new round.
  2. Store: round phases shoot, portal, catch, settle; the catch input; settling on leaving the app (the offline basis kept from the
     last complete round: `lastRoundMoney` already holds hit money only, so the save format stays); the portal and the catch pausing
     on a short interruption. Steps 1 and 2 are done in part 1, with the catch off.
  3. Balance: switch to the still basket, the 3-second shoot and the faster start; combo steps; offline earnings and best-round Trophies
     retuned; the best round starting over in the save; the simulator's three catch models. Tuned with the catch on in the simulator
     and the pacing test. Done together with step 4 (part 2), since the new numbers only pace right with the catch on. The simulator's
     catch models are in part 1. `catch.crossingHalfWidthM` is one number for every sport: football's wide goal needs its own when
     football gets the portal.
  4. Play field: first the catch scene, the swoosh and the combo in `docs/design-rules.md` as a proposal for the owner; then the portal
     look, the swoosh, the catch scene and its basket, no aim drag, the hand hint moved to the catch; `catch.enabled` on; screenshots;
     "How to test on the iPhone" below updated.
  5. Test panel (the instant round with a catch model), dev notes, the analysis.
- Open for the owner: upgrades for the catch (`docs/open-decisions.md` item 20).
- **Phone test of the visual overhaul**: frame rate in Expo Go with the arena, the crowd and the hit effects; how the synthesized
  sounds sound; whether the first sound lags while the players load; the banknote money icon, the money box at the left edge and
  the round result layout on the iPhone
  (both checked only on the Android emulator and the web).
- Income card icon: still stacks of coins while money is now shown as banknotes; redraw as a stack of bills if the owner wants them to
  match.
- Balance: tuned with the simulator's greedy bot, not with people. The bot's quiet stretches (17 min without a purchase while it
  saves for a trainer) overstate a player's. Known from a probe on the new engine: in football the keeper blocks about a third of
  everything and accuracy barely matters (the goal is wide); in golf a flat shot rolls past the hole below accuracy 20. Football and
  golf are not in version 1. Tune again after real play.
- Sound: synthesized placeholders; golf and football have no surface sounds of their own (walls and ceiling use the floor sound).
  Audio cheers (landing order) and popup streak words (firing order) count streaks separately.
- Icon, splash and store assets: template placeholders.
- Character: rig with knees, elbows, wrists and the shot cycle is in (2026-11-16); still missing: the face (shows when the character
  looks over its shoulder), the strain face and longer dip for heavy balls, limb fold-in on arrival, the new-ball roll-in, the football
  kick cycle (feet use the arm cycle for now) (design rules sections 8 and 9).
- Football and golf: data, target branches and simple drawings exist; untested on the phone, not in version 1.
- Hard mode, Trophies spending UI (sport selector), mastery display: not built.
- Phase 2 services: AdMob, RevenueCat, crash reporting (needs a development build and the Apple account).
- Follow-ups from the module agents: rolling decay for balls on the floor; Trophies for a new character; `formatUsd` for the remove-ads
  price; a `GameEvent` for the claimed offline double.

## How to test on the iPhone

```sh
npm install
npx expo start            # add --tunnel if the phone cannot reach the PC
```

Scan the QR code with the iPhone camera; Expo Go opens the app. Drag left or right on the field to aim; press Play to start a round.
Report what feels wrong in `docs/decisions.md` or as an issue; screenshots go into the PR that fixes them.
