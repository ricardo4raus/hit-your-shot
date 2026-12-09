# Hit Your Shot: Developer Notes

How work gets done in this repository. For people and AI agents.

## Ground rules (set by the owner)

1. **No direct commits to `main`.** Every change goes through a branch and a pull request. A ruleset on GitHub enforces this, including for the repository owner.
2. **No merge without green CI.** The `ci` check is required. It runs the private data scan, markdown lint, and, once the Expo project exists, `npm run typecheck` and `npm test`.
3. **Small commits.** One step per commit, with a message that says what and why. Several small PRs beat one big one.
4. **No personal data in the repository.** No real names, e-mail addresses, phone numbers or user-profile paths, in files or in commit metadata. Commit as the GitHub handle with the GitHub `noreply` e-mail (see below). CI fails on e-mail addresses and user paths.
5. **Build only Part 1 of `docs/game-design.md`.** Open items (Part 2) get a written proposal in `docs/open-decisions.md`, and the owner decides. Nothing from Part 2 is built before that.
6. **Multiple agents are welcome**, each on its own branch and its own files. The lead merges and resolves seams. Contract files (types, balance schema, store, services, app layout) change only through the lead.
7. **Research before inventing.** When a library, pattern or store rule is involved, check the current docs first (Expo changes every SDK). Prefer the simplest thing that is standard.

## Git identity (do this once per clone)

```sh
git config user.name "<github-handle>"
git config user.email "<github-id>+<github-handle>@users.noreply.github.com"
```

The numeric id is on `https://api.github.com/users/<github-handle>`. Commits made by an AI assistant end with its co-author trailer, which also uses a `noreply` address.

## Branch names

| Prefix | Use |
|---|---|
| `docs/` | design, analysis, decisions |
| `feat/` | a feature from Part 1 |
| `fix/` | a bug |
| `chore/` | tooling, CI, dependencies |
| `balance/` | number changes in `balance/` |

Delete branches after merging.

## Pull requests

- Fill in the template: what, why, checks.
- A PR that changes UI includes a screenshot (phone, portrait) and confirms the checklist at the end of `docs/design-rules.md`.
- A PR that changes a game number includes the simulator result.
- Merge with a merge commit (keeps the small steps), not squash.

## Commands

```sh
npm install                    # after cloning or when package.json changed
npx expo start                 # dev server; scan the QR code with the iPhone camera (Expo Go); add --tunnel if the Wi-Fi blocks it
npm test                       # all Jest tests
npm run typecheck              # TypeScript
npm run simulate               # pacing report and rule checks on the real engine
npx expo install <package>     # ALWAYS this instead of npm install for app packages
bash tools/check-private-data.sh                              # the same scan CI runs
npx --yes markdownlint-cli2@0.17.2 "**/*.md" "#node_modules"   # the same lint CI runs
```

## Agent worktrees

Module agents work in `.claude/worktrees/<name>` on branch `agent/<name>`. Do not reinstall packages there; link them:
`cmd //c "mklink /J node_modules C:\MobileApps\hit-your-shot\node_modules"`. The junction must stay untracked, so agents add explicit paths
and never run `git add -A`. Set the noreply identity in each worktree (`git config user.name`, `git config user.email`). Remove the junction
with `cmd /c rmdir node_modules` before deleting a worktree, or the shared packages go with it.

## Where things go

```text
hit-your-shot/
  CLAUDE.md        rules and context for AI assistants (short; points at docs)
  docs/            game design, analysis, decisions, design rules, dev notes
  balance/         every game number, one JSON file (when code starts)
  tools/           scripts: private data scan, pacing simulator (tools/sim/), PC testing, screenshots, sounds
  src/             the Expo project (when code starts)
  .github/         CI workflow and PR template
```

Shared code for all apps in the portfolio lives in `../_shared/` later; see `docs/shared-code.md` for the plan and the candidates.

## Testing on the PC

Most testing happens on the PC; the phone is for the final check of each PR. Two ways, both with fast refresh (save a file, the game
reloads):

```sh
npm run pc                    # Android emulator with Expo Go, the size of an iPhone 15/16 (393 x 852 points)
npm run pc -- --web           # the web build in the browser: starts fastest, no sound, no haptics
npm run pc -- --shot <name>   # PNG of the emulator screen into screenshots/ (ignored)
npm run pc -- --avd Pixel_8   # any other emulator from Android Studio's Device Manager
```

`npm run pc` needs Android Studio with its SDK and one system image (Android Studio > Device Manager > create any device installs one).
The first run creates the emulator `HYS_iPhone`, boots it (about a minute; later boots resume from a snapshot), installs the matching
Expo Go and opens the game. Close the dev server with Ctrl+C; the emulator keeps running for the next start. Mouse drag is a finger drag.
In the dev server's terminal, `r` reloads and `j` opens the debugger; Ctrl+M in the emulator opens the Expo menu.

What the emulator shows and what it does not:

| Same as the iPhone | Only the phone shows |
| --- | --- |
| Skia drawing, Reanimated, gestures, the store, the save, sound through expo-audio | frame rate: the emulator draws with the PC's graphics card, so smooth there says nothing about the phone |
| screen size in points, so layout and text wrapping match closely | iOS-only bugs in Expo Go (the invisible balls of 2026-11-15 were one), haptics, the notch and home bar of the real phone |
| the custom fonts (Lilita One, Nunito) | how the sounds feel through the phone speaker |

AI agents use the same tool: start the emulator, drive it with `adb shell input tap <x> <y>` and `adb shell input swipe ...` (pixels of
the 1179 x 2556 screen, three per point) and look with `--shot`. When `adb` reports `emulator-5562 offline` or "more than one device",
another program listens on an emulator port (on the lead's PC an audio driver daemon); pass `-s emulator-5554`.

When `--shot` saves a black picture (a PNG of about 18 KB) or Expo Go shows "isn't responding", the emulator's graphics card drawing
has stopped (seen while the PC's screen was locked). Close the emulator (`adb -s emulator-5554 emu kill`) and start it with software
drawing: `emulator -avd HYS_iPhone -gpu swiftshader_indirect -no-snapshot-load` (in the SDK's `emulator` folder), then `npm run pc`.
Software drawing takes about 150 ms a frame, so the game is slow there and its frame rate says nothing; the timers wait on the UI thread,
so a round can start seconds late.

## Test panel

Development builds (Expo Go, the emulator, `npm run pc -- --web`) show a **Test panel** at the bottom of Settings. Store builds never
do: it renders only when `__DEV__` is true, and the store refuses its actions otherwise.

| Button | What it does |
| --- | --- |
| Instant round | Plays one whole round at once and shows its result: the same shots, money, commentary, offers and save as a live round, resolved in one go without the clock or the animation. The aim is the simulator bot's (it leads the moving target, ±4° error). |
| Bot plays and buys: 10, 100, 1000 | That many instant rounds; after each, the simulator's bot buys what it would buy, through the same store actions as the buttons. Sound and haptics are off meanwhile. Shows the time taken, the money and the arms. About 100 rounds in 5 s on the emulator. |
| Add money: +1K, +1M | Adds money to the current sport, to try late-game purchases and screens. |
| Show FPS meter | A small pill under the top bar: the average frame rate and the worst frame (ms) of the last 2 s, measured on the UI thread (`src/dev/FpsMeter.tsx`). Off by default; when off, or in a store build, nothing of it runs. The emulator's numbers say nothing about the phone (see above); read it in Expo Go on the iPhone. |

Use it to reach a later state of the game in seconds (three arms, high levels, big numbers) and then look at it live; **Start over**
above it returns to a new game. For thousands of rounds and the rule checks without any screen, use `npm run simulate`
(`tools/sim/`), which runs the same engine about 3,700 times faster than real time. The panel is `src/dev/`; its store actions are
`devPlayRoundNow` and `devAddMoney` in `src/store/game.ts`.

Fast refresh and the save: after an edit to `src/store/game.ts`, fast refresh makes a new store and the old one stops its timers and no
longer saves (2026-12-08). Before that, the old store's save loop overwrote new progress with stale state every 5 seconds. If progress
still looks lost after editing store code, reload the app (`r` in the dev server's terminal) before testing further.

## Screenshots without a phone

`npm run screenshot` exports the web build (`expo export --platform web`), serves it from a local port, opens it in a headless Google
Chrome at 375 × 812 points and writes PNGs into `screenshots/` (ignored): idle, aimed, six frames of the first shots, mid-round, result.
Copy the ones a PR needs into `docs/screenshots/` (committed, overwritten each time). Needs Chrome installed; pass `--chrome <path>` if it
is not in the default place, `--skip-export` to reuse the last `dist/`.

`--catch` takes the portal round instead (2026-12-09): the portal hoop, a strip of frames through the swoosh, the first catch with its
hint, the rain with the pointer sweeping the basket, the result, then a seeded save with eight arms for a dense rain (`c02-*`, `c03-*`).
The catch is on in `balance/balance.json` (`"enabled": true` in the `catch` block, with a 3-second `shootSeconds` and a still target), so
no local change is needed; the tool stops with a message if the catch is ever switched off again.

The web build is the real app: Skia draws through CanvasKit (the `.wasm` is copied into `public/`, ignored), the save uses
`localStorage` (`src/services/stringStore.web.ts`), haptics and audio are no-ops. It exists for looking, not for shipping; the phone is
the product.
