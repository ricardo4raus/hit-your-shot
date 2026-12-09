# Decision Log

Owner decisions and the reasons, newest first. When an item is decided it also moves from Part 2 to Part 1 of `docs/game-design.md`.

## 2026-11-15

| Decision | Reason / note |
|---|---|
| Name is final: **Hit Your Shot: Idle Sports**. Domain `.app` or `.io`. | Web search found no exact App Store match; `.com` is taken. Registrar, App Store Connect, trademark and handle checks still to do before the first TestFlight build. |
| **The target moves** in every sport. **Obstacles only in hard mode**, never in the normal loop. | Keeps aiming meaningful every round; keeps the casual loop clean. |
| **Characters are per sport**, not global. | Each sport has its own limb line (arms or feet), so a global character made no sense. New sport starts at one limb. |
| **Trophies** are the sport-unlock currency. | A small global currency earned at milestones in every sport; buys nothing else in version 1. |
| **Small, capped offline earnings** in version 1. | The name says Idle; players expect a welcome-back screen. |
| **Tech: Expo, Skia, Reanimated, Zustand, pure TypeScript engine, Jest, simulator. No physics library in version 1.** | Reasoning in `docs/open-decisions.md` item 14. The owner asked why no physics library; answered there. |
| **Version 1 scope** as proposed in `docs/open-decisions.md` item 13. | Basketball only, 3 balls, 1 and 2 arms, 3 upgrades, spread cone, sliding basket, result panel, offline earnings, two rewarded placements, remove-ads purchase, no interstitials. |
| **Every sport starts with one limb of the kind the sport uses**: one arm in basketball and golf, one foot in football. More characters add more of that limb. | Owner addition. The feet make football its own gag. |

## 2026-11-15, round 2

| Decision | Reason / note |
|---|---|
| All remaining proposals accepted: round 10 s; football then golf; mastery bonus +10% per maxed sport; hard mode at mastery, ×3; limb spacing 0.35 × target width; "about $X per round" ball line; remove-ads around $2.99 and ×2 every third round; video ads may show the reveal; domain `hityourshot.app`. | Owner: "go with all your proposals". |
| **No cap on limbs. Limbs are procedural.** An algorithm attaches each new limb so it looks roughly natural; no new art per limb. | Owner wants to scale the count without designing more limbs. Soft performance cap in `balance.json`, raised as devices prove it. |
| **Extreme ball volume is supported.** Many limbs × high fire rate × light ball = hundreds of balls in flight, spreading, bouncing off rim, board, floor and walls. | Owner: must work even when it is not the best way to play. Drives the renderer (one Skia atlas draw, pooled balls) and the engine (cheap per-shot resolution, trajectory as segments). |
| **Code starts.** | All items decided. |

### Why a mobile app needs a domain

- **App Store and Google Play require a privacy policy URL** on the listing, and Apple also wants a support URL. Both must be hosted somewhere. A GitHub Pages address works, but it carries the GitHub handle and the repository name; a domain reads as a product.
- **Support contact.** App Store Connect asks for a support e-mail that is shown to users. With a domain it is `support@` the domain, not a personal mailbox. That is also the owner's privacy rule in practice.
- **Ads and consent.** AdMob's consent form and the Play Store "Data safety" section link to the same privacy policy page.
- **Name protection.** Once the game is in the stores, the domain is the first thing a copycat registers.
- **Later:** universal links (open the app from a shared link), a one-page site for videos, and a press page. All need the domain to exist first.
- Cost: roughly $15 to $20 a year for `.app` (always HTTPS, enforced by the registry, which the stores like).

## 2026-11-15, lead decisions while building (owner may overrule)

| Decision | Reason / note |
|---|---|
| Hoop window widened: ball radius 0.09 m (foam 0.9×, regulation 1.0×, medicine 1.1×), hoop half width 0.26 m, muzzle spacing 0.08 × target width, group span at most 0.10 × field width. | With the first numbers only the center limbs could ever score at perfect aim, so accuracy was worthless and extra limbs added nothing. Found by the simulator. |
| The income estimate aims each sample where the target will be (tracking) and uses 64 samples. | With a fixed aim at the mean position, the estimate credited misses to the target motion instead of the spread; with 24 samples it was ±50% at low hit rates. |
| Upgrade effects per level: accuracy ×0.8 spread, fire rate +8%, income +15%; costs 12 × 1.25 to 1.3^level; characters 15000 × 5.5^(n−2); balls 0 / 500 / 6000; Trophies every 5 levels; football at 19 Trophies, golf at 45. | First simulator pass against the pacing targets in `docs/analysis.md`. See `docs/pacing-report.md`. |
| The greedy bot's quiet-stretch target is reported but not asserted in CI. | The bot saves every coin for the next limb; a player buys small things meanwhile. |

## 2026-11-15, first phone test (owner)

| Decision | Reason / note |
|---|---|
| **Buying only between rounds.** Upgrade, ball and character purchases are refused while a round plays; the buttons are disabled. | Owner: "each round it shoots the balls, and when the round ends I upgrade". |
| **No drop shadow on interface elements.** Every outline the same width on every side. Press feedback is a small scale. | Owner: the hard shadow under buttons read as a thicker bottom line. |
| Settings button in the top right corner, not centered. | Bug in the first top bar layout. |
| Art sources: code and hand SVG first, CC0 packs (Kenney) for props, AI tools (Recraft, Firefly) only for concepts and always redrawn. | Owner asked where models and ball designs come from. See `docs/design-rules.md` section 15. |

Bug found on the phone: balls were invisible. The ball layer used a Skia `Atlas` fed from an offscreen sprite surface, which did not render in Expo Go on iOS. Replaced by one path of circles rebuilt on the UI thread per frame (ink stroke under the fill), with plain arrays crossing to the UI thread.

## 2026-11-16, second phone test (owner)

| Decision | Reason / note |
|---|---|
| **Third-person view.** The field is seen from behind the character, like the first reference screenshot: character big in the lower middle, target ahead and small, balls fly into the picture. | Owner: "what I actually wanted is a character shooting the balls from third person view, similar to that picture". Replaces the side view of the first build. |
| **Cards disappear during a round.** They slide away when the round starts and come back when it ends. | Owner: "while in a round the upgrade buttons should disappear". |
| **No result card.** When the round ends the character stops shooting, the cards come back, and one play button appears centered above them. | Owner: "no card pops up, just the character doesn't shoot anymore and the upgrade buttons pop up. Then above the upgrade buttons, centered, ... a button that lets you play the round again". The round's money and the commentator line stand over the button without a panel. |

Verified on the owner's phone before this change: balls visible with outlines (fix of 2026-11-15 works).

## 2026-11-16, lead decisions for the third-person build (owner may overrule)

| Decision | Reason / note |
|---|---|
| The player aims **sideways only** (a yaw); the engine solves the launch power and height for the sport's arc. | From behind, up and down on the screen is depth, which a finger cannot judge. Tracking the sliding basket is the skill; power errors come from the spread. |
| The spread is a **cone**: the same accuracy number scatters shots left/right and short/long. | One number, one visible cone on the floor. The basketball launch speed sits just above the slowest speed that reaches the hoop, which makes the lob forgiving in power and keeps it on screen. |
| Limbs **converge on the aim point** instead of shooting parallel. | Seen from behind, parallel shots from a limb 0.2 m off the center line miss a 0.46 m basket almost always, so a second character would have been a second miss. Convergent, every limb is a full extra shooter, which is what the design wants ("a big fire-rate boost"). |
| The hoop stands at 6.5 m depth (4 m from the character) instead of 8 m; the hoop slides sideways ±1 m. | At 8 m the basket is a dot on a phone from behind. 4 m is a long mid-range shot and the basket reads. |
| Side walls at ±4 m (basketball), ±6 m (football, golf). Wild shots bounce back into the picture. | Owner (round 2): balls should go everywhere and bounce. |
| Camera: 2.4 m behind the character, 1.5 m high, horizon at 48% of the height, focal length 0.8 × height. | The character spans about 60% of the height, the lob's apex stays under the money pill, the backboard clears the top bar. Numbers in `src/features/play/camera.ts`. |
| The pacing simulator of PR 16 was never merged (the PR was closed on 2026-11-15); the balance numbers and pacing report it produced are not on `main`. | Found while preparing this change. It comes back in a separate PR, adapted to the yaw aim, and the balance is tuned again then. `docs/STATUS.md` says so. |

## 2026-11-16, lead balance decisions with the simulator (owner may overrule)

| Decision | Reason / note |
|---|---|
| The simulator of the closed PR 16 is back, with the bot aiming a yaw through `predictYaw`. `npm run simulate` writes `docs/pacing-report.md`; the pacing test asserts the early targets in CI. | Tuning by hand against the third-person engine would be guesswork. |
| Numbers from PR 16 kept: upgrades to level 60 from $12 (accuracy ×1.25, fire rate and income ×1.3 per level; accuracy ×0.8 spread, fire rate +8%, income +15% per level); trainers $15,000 × 5.5 per extra limb; balls $0 / $500 / $6,000 worth $3 / $10 / $40 with 0° / 2° / 5° penalties; Trophies every 5 levels, 1 per new ball, best-round decades from $1,000; football at 19 Trophies, golf at 45. | On the new engine they meet every pacing target of `docs/analysis.md` except the bot's quiet stretch: first upgrade 14 s, ball swap 4.1 min, second limb 14.8 min, third 26.1 min, second sport 65.9 min (medians over 6 seeds). |
| Ball radius 0.12 m and hoop radius 0.23 m stay (PR 16 had widened them for parallel limbs). | Limbs converge now, so the outer limbs do not need a wider hoop; real proportions read better from behind. |

## 2026-11-16, third phone test (owner)

| Decision | Reason / note |
|---|---|
| **Bigger basket.** Hoop radius 0.23 m → 0.32 m, ball radius 0.12 m → 0.10 m, rail swing 4.5 s → 5.5 s. | Owner: "too difficult to hit a shot". With a thumb's aim error of about ±8°, the foam ball now lands about half the time at accuracy 0 and three quarters at level 10 (was a fifth and 40%). |
| **The aim line is the flight arc**, not a line on the floor: the arc a perfect ball flies from the hand to the aim point, with the spread's two edges as thin arcs beside it. | Owner: "the aim line should show the fly line of the ball ... the perfect way a ball would go". |
| Costs re-tuned for the easier basket: balls $1,200 / $15,000, trainers from $50,000, best-round decades from $3,000, football at 22 Trophies and golf at 50. | The wider hoop doubled early income; the simulator put the second trainer at 7.5 min and the second sport at 16 min. After the re-tune every target but the bot's quiet stretch is met again; see `docs/pacing-report.md`. |
| Art tools: Higgsfield is for the store video and ads, not for in-game art; Recraft or Illustrator/Firefly for native SVG; Kenney for props; code for everything round. | Owner asked "Higgsfield or other tools". Section 15 of `docs/design-rules.md` updated. |

## 2026-11-16, lead decisions from the first screenshots (owner may overrule)

| Decision | Reason / note |
|---|---|
| A **screenshot tool** (`npm run screenshot`): web export, headless Chrome at 375 × 812, PNGs into `screenshots/`, the chosen ones committed to `docs/screenshots/` with each UI PR. | The owner agreed (2026-11-16) that the lead needs to see the game before shipping; so far every look came from the owner's phone. |
| Camera moved **behind the right shoulder** (0.9 m to the right, 3 m back, 1.5 m high, turned to look at the target). Character left of center, target on the center line. | From dead behind, the shooting hand was behind the head and the arc a vertical line. |
| **Release height 2.0 m** (was 1.6 m, chest). | The arc now starts above the head, where a set shot leaves the hands, instead of out of the back of the skull. Launch speeds follow. |
| The commentator's line sits in a paper **pill**, like the money counter. | Plain ink text over the character's shirt was unreadable. A pill is not a panel. |

## 2026-11-16, the character rig (owner asked, lead built)

| Decision | Reason / note |
|---|---|
| **Rig in code**, not hand animation: a skeleton posed by two-bone inverse kinematics every frame, with a shot cycle per arm (dip, rise, flick, follow-through, return). Numbers and timings in `src/features/play/rig.ts`. | Owner: "not realistic, but good movement; bend the knees before shooting, stretch the arm, flick the hand; each addable arm should know how it has to be animated". Code is the only way the uncapped procedural arms all move. |
| The cycle is **squeezed into the fire period** when shots come faster than 0.95 s apart. | A fast arm must pump, not freeze or skip the dip. The release always sits at the engine's fire time. |
| The hold is the ball at the chin with elbows out; the torso is a trapezoid that leans into the dip. | From behind, a ball held at the chest hides behind the back; at the chin the forearms show beside the torso and the dip reads. |
| Still open for the owner to judge from the screenshots and the next phone test: whether the code character is good enough or body parts should be commissioned (plan step 4 of 2026-11-16). | The rig stays either way; an artist would replace the shapes, not the motion. |

## 2026-11-19, fourth phone test (owner)

| Decision | Reason / note |
|---|---|
| **Hit feedback.** Net swish, a ring spreading from the rim, a green coin popping up from the hoop, the money pill popping. | Owner: "no feedback when a ball goes through the ring". Per design rules section 9; sound still missing. |
| **Smaller, slimmer character.** Camera 3.8 m back (was 3.0), torso 0.26 m wide (was 0.30), thinner arms and legs, smaller head. | Owner: "too big and too fat". |
| **Money as a green coin and plain digits**, never display lettering: pill, prices on buttons, round result, shop, offline panel. `cash` yellow stays for "NEW!" only. | Owner: "the 3D money font or style is not good; a green money icon that makes sense and the numbers like a normal mobile game". |

## 2026-11-22, visual overhaul (owner)

The owner asked why the game looks boring and amateur next to popular mobile games, read the review (flat unlit shapes, programmer-art character, empty pastel court, debug-looking aim lines, almost no hit feedback, no sound, flat web-form buttons, interface over the character), and said: "change everything you have found; the hit feedback with the coin going up is not good".

| Decision | Reason / note |
|---|---|
| **New art direction "polished arcade"** replaces the flat pastel look: saturated, lit from the upper left, 2-3 tones per shape, gradients, soft shadows, glow for lights and effects, full backgrounds. Outline, fonts and deadpan voice stay. Design rules sections 1, 3, 4, 6, 8, 9, 10, 11, 12, 14 rewritten. | The flat rules were consistent but read as a wireframe. |
| **Arena, stadium and course** drawn in full (crowd, lights, banners, wood court with lines; striped pitch with keeper figure; fairway with trees). Hoop with framed glass board, three-tone rim, mesh net. | `src/features/play/layers/court/`. |
| **Character in a basketball kit**: red-pink jersey, number 7, invented name "SWISH", shorts, striped socks, sneakers, headband; shaded limbs, real hands; squash and stretch in the shot. "Not an athlete" dropped for this character. | `src/features/play/character/`. |
| **Hit feedback**: flash, ring, sparks and confetti, popup words ("SWISH!", streak words), fire trail on streaks, shake on streak milestones only, money pill pops when the ball lands. **No rising coin.** Missed balls shrink away after landing. | Owner disliked the coin. `src/features/play/fx/`. |
| **Aim guide**: flowing dots, a landing ring, a subtle spread zone instead of grey arcs. | The old lines read as a debug overlay. |
| **Sound**: 10 synthesized effects (`npm run sfx`, `assets/sfx/`) through expo-audio, timed to what the player sees, crowd cheer on streaks. | The game was silent. Needs a listen on the phone. |
| **UI**: 3D buttons with a lip, Lilita labels, navy tray, new card icons (target, lightning, coin stack), "Lv" chips, round settings button. Money stays the green coin with plain digits (2026-11-19). "NEW BEST!" tag; commentator line as a small caption right of the character. | Buttons looked like web forms; the result covered the character. |
| **Camera**: telephoto (8 m back, focal 1.68), the hoop about 35% larger, the character about the same size as on 2026-11-19; the sideways offset follows the target distance so the character is on screen in every sport. | `src/features/play/camera.ts`. |

## 2026-11-22, ad offers and the income boost (owner)

After the first look at the overhaul on the phone the owner reported that "PLAY AGAIN" overflowed its button, that the "×2 next round" button covered the upgrade controls so upgrading without watching the ad was hard, and asked for offers like other mobile games: clickable cards that pop up on the left and stack from the top, and ads that give stackable time instead of one doubled round.

| Decision | Reason and notes |
| --- | --- |
| **Income boost replaces "×2 this round"**: each rewarded ad adds 10 minutes of ×2 income on top of what is left, up to 2 hours (`balance.ads`). A round that starts while the boost runs pays ×2 for the whole round. The boost is global (all sports) and runs in wall time, also while the app is closed. | Owner request. No cooldown in rounds any more; the 2-hour cap limits it. Engine: `boostLeftMs`, `canAddBoost`, `addBoost` in `src/engine/ads.ts`. Save version 2: old saves start with no boost. |
| **Offer cards on the left**, under the top bar, stacking from the top, oldest first. They slide in between rounds, have a bar that runs down over 60 seconds, and hide during a round (an ad in the middle of a 10-second round would eat it). The boost card stays after a tap while another 10 minutes fit, so ads can be stacked one after another. A navy pill above the cards counts the boost down, also during rounds. | Owner request. `src/features/offers/OfferStack.tsx`. Nothing ad-related sits near the play button or the cards any more. |
| **The offline double also waits as an offer**: "Keep" on the welcome-back panel closes it, and the double stays on the left until its bar runs out or the sport is switched. | Gives the stack a second kind of offer; "Keep" no longer throws the double away at once. |
| **Remove-ads** makes every offer free (no ad), as before. | Unchanged promise of the purchase. |
| **The play button grows with its lettering** (minimum 176 pt) instead of a fixed width. | "PLAY AGAIN" was cut off on the phone, where font metrics differ from the web build. |

## 2026-12-08, lead decisions from the review of the visual overhaul (owner may overrule)

The owner asked for a review of PR 26 before merging it, with the findings fixed. The review and the new PC emulator (`npm run pc`)
found these.

| Decision | Reason and notes |
| --- | --- |
| **An offer being paid is never dropped.** While an ad plays, the card's timer cannot remove its offer; offers that ran out meanwhile go when the ad is over. A dropped offline double is saved at once. | A double whose bar ran out during the ad paid nothing after the player had watched it. |
| **The stored boost is clamped to now + 2 hours on every save** (`clampBoost` in `src/engine/ads.ts`). | A boost bought with the clock set forward read as a frozen 2 hours for as long as the clock had been moved, and doubled every round meanwhile. |
| **Offline earnings below $1 pay nothing** (`balance.offline.minPayout`). No welcome-back panel and no double offer then. | Early in the game a minute away earned about $0.30; the panel showed "+0" and offered to double it. Pacing unchanged (`docs/pacing-report.md`). |
| **A scoring ball makes no bounce sound** when the net, the goal or the hole catches it. | Every swish also played the rim clank. |
| **The play field is sized from the screen's measured layout**, not the window size. | On Android the window size leaves out the system bar the app draws under; a strip of sky showed below the court. |
| Smaller fixes: a maxed upgrade button is inert (no haptic, disabled for screen readers) but keeps its color; the shop's ball swatches are lit from the top; the boost timer stops ticking when the boost ends; money pill pops still waiting are cancelled when a round is abandoned. | Review findings. |

## 2026-12-08, test tools (owner asked, lead built)

The owner asked for a testing mode that scores each throw without the animation and plays the game much faster than real time.

| Decision | Reason and notes |
| --- | --- |
| **The simulator checks every round and every spend** (`tools/sim/checks.ts`): sane round numbers, money that adds up, a save that loads back unchanged. Broken rules fail `npm run simulate` and the pacing test in CI. | The simulator already played the real engine about 3,700 times faster than real time; now each of its rounds is also a rule test. Other bot types and long runs were left out: the bugs found so far were in the store, the sound and the drawing, which the simulator does not run. |
| **A test panel in Settings, development builds only** (`src/dev/`, `docs/dev-notes.md` "Test panel"): instant round, the bot playing and buying 10, 100 or 1000 rounds, and added money. Two store actions, `devPlayRoundNow` and `devAddMoney`, refused outside `__DEV__`. | Rounds go through the real store (result, offers, save, purchases), so the panel tests the code the simulator skips, and reaches a late-game state in seconds. |
| **No speed-up of live rounds with the animation.** | Every layer of the play field, the sounds and the money pops read the wall clock; scaling time would touch all of them. The instant round covers the need without that risk. |

## 2026-12-08, money icon and the round result on Android (owner asked)

The owner sent a picture of two green banknotes as the money icon, and a screenshot of the round result on the emulator: the money pill
too tall and the commentator's caption half hidden behind the play button.

| Decision | Reason and notes |
| --- | --- |
| **Money is shown with two green banknotes** (`MoneyGlyph` in `src/ui/money.tsx`), one over the other and both tilted, in the game's style: `good` bills lit from the top, a lighter inner panel, a round seal with "$", ink outlines. Below 26 pt the seal's sign and the corner dots are left out. It replaces the coin everywhere money appears. | Owner decision. The Income card's icon (stacks of coins) is unchanged for now. |
| **The face of a pill never grows** (`Pill` in `src/ui/sticker.tsx`). | On Android a growing face inside the absolutely placed result group stretched the pill to the group's full height; the caption was then laid out below the group, behind the play button. |
| **The round result's group starts at 42% of the screen width (was 44%), and amounts longer than six characters ("999.99K") use the next money size down.** | The widest amounts did not fit in the space right of the character on a 393-point-wide phone. |
| **Development only: the store's timers stop when fast refresh replaces `src/store/game.ts`.** | The old store's save loop kept running after an edit and wrote its stale state over the new progress every 5 seconds; on the emulator a long test-panel run was lost on the next start. |

## 2026-12-09, the money box at the left edge (owner asked)

| Decision | Reason and notes |
| --- | --- |
| **The money counter sits top left in a box attached to the left edge of the screen** (`src/features/play/TopBar.tsx`), no longer in a floating pill top center. The box has no outline on the left (the screen edge), rounded right corners, the ink outline on the top, right and bottom, and a lip under it. It sits under the status bar, level with the settings button. | Owner decision. A first version hung the box from the top edge (2026-12-08); the owner wanted it on the left side instead. |
| **The box's face is a darker navy than the cards' tray** (`panelDeep` to 35% darker). | Owner: the white digits must read better. |
| **On a hit the digits and the banknotes pop, the box stays put.** | A scaling box would come loose from the screen edge. |

## 2026-12-09, the portal round (owner)

The owner proposed a new round: a still basket, a short shoot, the basket as a portal, and a second scene where the scored balls fall out
and the player catches them for combos. The lead evaluated it and recommended answers to the open points; the owner accepted all of them.
A review of the written rules then raised two more questions, which the owner answered the same day. Rules in `docs/game-design.md`
Part 1 (Core loop, Aiming, The target stands still, Round flow, Where a ball falls, The catch basket, Combos); reasoning and risks in
`docs/open-decisions.md` item 19.

| Decision | Reason and notes |
| --- | --- |
| **The basket stands still in the middle.** No sliding rail. | Owner. The rail existed to make aiming a decision every round. |
| **No aiming.** Every limb shoots straight at the middle of the hoop; the drag on the field no longer aims. | Lead recommendation, accepted. The skill moves to the catch, so the player does one thing at a time. |
| **The shoot lasts about 3 seconds** (`shootSeconds`, 2 and 4 to be tested). Accuracy and fire rate work as before. | Owner. |
| **The starting fire rate is raised** so the first round has about 8 to 10 shots. | Owner, after the review: at today's starting rate a 3-second shoot is about 4 shots, so early catches would have 0 to 2 balls. |
| **The basket is a portal.** Scored balls go through it; then the view swooshes into a second scene where they fall out of a portal at the top, and the player moves a catch basket left and right. | Owner. |
| **Where a ball went through the hoop, left to right, decides where it falls.** Center falls in the middle, barely in at the far right falls at the far right. | Owner. Accuracy now pays twice: more hits, and hits closer to the middle. |
| **Combos:** catches in a row build a combo, a dropped ball ends it, the next catch starts a new one. | Owner. |
| **A scored ball pays as before; a caught ball adds a catch bonus** of its hit money times the combo multiplier. | Lead recommendation, accepted. Keeps the idle core: catching is an upside, never a gate. |
| **The balls fall in the order they scored, with the same time gaps.** | Lead recommendation, accepted. A higher fire rate means a denser rain. |
| **The catch lasts at most about 4 seconds** (`catch.maxSeconds`). When the balls would take longer, the gaps shrink and they fall as a dense rain. | Owner, after the review: with hundreds of hits the real gaps would make the catch 30 seconds or longer, and every round longer as the game goes on. Merging balls into bigger ones and a longer catch were the other options. |
| **The combo multiplier grows with the combo in steps up to a cap**, numbers in `balance.json`. | Lead recommendation, accepted. Tuned with the simulator. |
| **Upgrades for the catch** (a wider basket, a magnet) are a separate decision, later. | Owner. Open as Part 2 item 20. |
| **`CLAUDE.md` describes the portal round** instead of the aimed shooting line. | Owner approved the lead's proposal. |

## 2026-12-09, lead decisions for the portal round (owner may overrule)

| Decision | Reason and notes |
| --- | --- |
| The spread cone stays on screen between rounds and during the shoot, now as the arc to the middle of the hoop with its two edges. | Without aiming it still shows what the accuracy upgrade buys. |
| The swoosh into the portal and back takes under a second each. | It plays every round; a long one would make the game feel slow after the first few rounds. |
| The swoosh starts a short beat after the end of the shoot or the last hit, whichever is later. Missed balls still bouncing are left behind. | A missed ball can bounce for up to 6 seconds (`physics.maxFlightSec`); waiting for it would be dead time. All shots are resolved when they fire, so the store knows the last hit in advance. |
| No ball scored: no portal, no catch; the round ends after the shoot. | Nothing to catch. |
| Hit effects (swish, flash, money pop, streak) still play when a ball goes into the portal. | The hit is still the moment money is earned. |
| The order is the moment each ball went through the hoop, not the moment it was fired. | A ball that rattles on the rim can go in after a later shot. |
| Only the sideways crossing point counts, divided by one fixed number for every ball (`catch.crossingHalfWidthM`) and clamped to −1 to +1. | The real largest offset depends on the ball's size and the rim; a fixed number keeps the mapping the same for every ball. Front and back have no place in a scene seen from the front. |
| The catch basket starts in the middle, follows the finger's sideways position directly, and catches a ball whose center is inside its opening at its rim. All balls fall at the same speed. | Direct control reads best on a phone; one fall speed keeps the order readable. |
| The catch has its own word, **combo**. "Streak" stays the hit streak on the court. | The game already has a hit streak with its own effects and words. |
| The catch bonus is the money the hit paid (with income, mastery and the ad boost already in it) times the multiplier for the combo count including this catch, paid at the catch. | The ad boost then doubles the bonus too, and is never applied twice. |
| A combo lives within one round. | Simple to read; every round is a fresh try. |
| The round's money, the best round, "NEW!" and the best-round Trophies include the catch bonuses. The shop's "about $X per round" and the offline earnings count hits only. | The result shows what the player made. The estimate and the offline money must not depend on skill nobody shows there. |
| The best round starts over with the portal round; earned Trophies stay and no milestone pays twice. | A best from 10-second rounds would block "NEW!" and the best-round Trophies for a long time. |
| Leaving the app during a round settles it at once: every fired shot that scores pays, balls not yet caught count as dropped. Such a round does not become the basis of the offline earnings; the last complete round's hit money stays the basis, kept apart from its bonus money in the save. | The catch makes a round longer; leaving must not throw the hits away. Leaving mid-round is the usual way to quit, so a partial round as the basis would cut the offline earnings to almost nothing. |
| A short interruption (Control Center, a notification) pauses the portal and the catch; the shoot keeps running. | Balls must not drop, and the swoosh must not play, while the player cannot see them. |
| A round settled by leaving otherwise counts like any round (rounds played, best round, best-round Trophies). | A partial round cannot beat a full one unfairly; one rule is simpler for the store. |
| `catch.maxSeconds` limits the time from the first drop to the last; the delay before the first drop and the fall come on top. | One clear meaning for the number. |
| The simulator gets catch models: an average catcher (balance is tuned for it), one that catches nothing (must still progress) and one that never moves the basket. | The never-moving catcher shows how much of the combo bonus is free for an accurate player. Pacing targets in `docs/analysis.md` stay; the shorter shoot earns fewer hits per round, so costs, offline earnings and the best-round Trophies need retuning. |

## 2026-12-09, lead balance decisions for the portal round (owner may overrule)

| Decision | Reason and notes |
| --- | --- |
| `shootSeconds` 3, the basketball hoop's motion amplitude 0, `catch.enabled` on. | Owner decisions of 2026-12-09, switched on with the catch scene. |
| Base fire rate 1.4 → 2.3 shots per second: about 10 shots in round 1 with the foam ball (×1.35), about 6 hits. | Owner: 8 to 10 shots in the first round. |
| Combo steps ×1 from 1, ×1.5 from 5, ×2 from 10, ×3 from 20 (cap). | First values; the simulator's average catcher earns about as much in bonuses as in hits. |
| Best-round Trophies from $30K (was $3K); football unlocks at 20 Trophies (was 22). | Catch bonuses lift the best round; with the old threshold football was affordable at 38 min instead of 60 to 90. |
| Pacing is tuned for the average catcher (2.5 lanes per second, misses 10%); a bot that catches nothing reaches the second limb at about 26 min instead of 14. | Catching is an upside, never a gate: the hits alone still carry the game. |
| Offline earnings unchanged (5% of the last round's hit money per minute). | Not retuned yet: the trickle follows the hit money of the last round, which the new numbers change; to be checked after real play. |
| Offers wait until the view has swooshed back from the catch. | The design keeps offers hidden until the court is back. |
