# Hit Your Shot: Idle Sports — Game Design

Status: **approved, development started 2026-11-15; the portal round decided 2026-12-09; one item open (Part 2)**
Created: 2026-11-15. Last owner decisions: 2026-12-09, the portal round (see `docs/decisions.md`).

This document has two parts:

1. **Approved** — decided by the owner. Build on these.
2. **Open** — not decided yet. Do not build these until the owner decides. Proposals for each are in `docs/open-decisions.md`.

---

## Part 1: Approved

### Name

- **Hit Your Shot: Idle Sports** (final, 2026-11-15).
- The name must **not** mention the arms. The multi-limb characters are a surprise for the player.
- Domain: **`hityourshot.app`** (decided 2026-11-15, round 2). Not registered yet. Why a mobile app needs one: `docs/decisions.md`.

### Genre and pitch

A mobile sports shooter with idle/upgrade progression. A character shoots balls at a target (hole, basket or goal) during short timed rounds. Every hit earns money. The money buys upgrades, so each round goes better than the last.

### Core loop

1. The player starts a round. The character shoots at the target for a short time: **3 seconds** (`shootSeconds` in `balance.json`; 2 and
   4 to be tested; owner, 2026-12-09). This replaced the 10-second round of 2026-11-15.
2. Every ball that goes in earns money and flies through the target into a **portal**.
3. The view swooshes through the portal. The scored balls fall out of it, and the player **catches** them with a basket for a combo bonus.
4. Between rounds the player spends money on upgrades. **Nothing can be bought while a round runs** (owner, 2026-11-15): the round is for shooting, the pause after it is for buying.
5. Repeat. Every round gets better.

### View (2026-11-16)

- The game is seen **from behind the character** (third person), like the first reference screenshot: the character stands in the lower middle of the screen with its back to the player, the target is ahead and smaller, balls fly into the picture and come back out when they bounce.
- The side view of the first build was replaced on the owner's second phone test (2026-11-16).
- The catch scene of the portal round (2026-12-09) has a view of its own: the portal at the top, the catch basket at the bottom.

### Aiming (2026-12-09)

- **There is no aiming** (owner, 2026-12-09). The basket stands still in the middle and every limb shoots straight at it. The skill moved
  to the catch (below).
- The engine still picks the launch height and power so that a perfect shot drops through the middle of the hoop.
- How close the balls follow the perfect shot depends on the **accuracy** upgrade. The spread is a cone around the perfect shot: a ball can
  go left or right and also short or long.
- Accuracy is shown as a **spread cone**: the arc of the perfect shot, with the same arc swung to both edges of the spread, drawn thin
  beside it. It narrows with each level and widens with heavier balls (2026-11-15).
- The basket is **wide**: hoop radius 0.32 m for a 0.10 m ball, about a kids' hoop (owner, third phone test 2026-11-16).
- History: from 2026-11-15 to 2026-12-09 the player dragged left or right to aim a shooting line at a basket that slid on a rail.

### The target stands still (2026-12-09)

- The basket **does not move** and stays in the middle (owner, 2026-12-09). This replaced the sliding basket of 2026-11-15, which existed
  to make aiming a decision every round; without aiming it has no job.
- Football and golf are not in version 1. Whether their goal and hole stand still too is decided when they are built.
- **Obstacles are never part of the normal loop.** They belong to hard mode only (see below).

### Round flow (2026-12-09)

A round has three parts. This replaced the round flow of 2026-11-16 in its middle; the start and the end stay as they were.

1. **Shoot.** The player presses the play button. The upgrade cards slide away and every limb shoots at the basket for `shootSeconds`.
   With poor accuracy some balls miss and bounce away as before; they are gone. A higher fire rate puts more balls in the air.
2. **Portal.** The basket is a **portal**: every ball that goes through the hoop disappears into it. When the last ball of the shoot is
   done (scored, at rest or gone), the camera **swooshes** through the hoop into the other dimension. The swoosh takes under a second.
3. **Catch.** A new scene: the portal is at the top, the player's **catch basket** at the bottom. The scored balls fall out of the portal
   **in the order they scored**, with the same time gaps between them, so a higher fire rate means a denser rain. The player drags left
   or right anywhere on the screen to move the basket. When the last ball is caught or dropped, the view swooshes back.

At the end nothing pops up, as before: the cards slide back, and above them, centered, one **play button** starts the next round. Over
the button stands the money the round made (hits and catch bonuses together), "NEW!" beside it on a best round, and one commentator line
under it. The first round is started with the same button.

### Where a ball falls (2026-12-09)

- Every ball that falls out of the portal **was scored** on the basket just before. Missed shots never reach the other dimension.
- **Where it went through the hoop decides where it falls**, left to right: a ball that went in dead center falls in the middle; a ball
  that went in a little left falls a little left; a ball that only just went in at the far right falls at the far right.
- The engine measures how far from the hoop's center the ball's center crossed the hoop, sideways only (front and back do not count), as a
  share of the most a scoring ball can be off center. That share, from −1 to +1, is the ball's place across the width the balls fall in.
- So accuracy pays twice: more balls go in, and they fall closer to the middle, where they are easier to catch.
- When very many balls score (many limbs, a high fire rate), at most `maxFallingBalls` are in the air in the other dimension at once; the
  rest wait in the portal and come out in their order as soon as there is room. The basket can catch several balls at the same time.

### Combos (2026-12-09)

- Every ball has its place in the order. Catches in a row form a **streak**. A ball that drops past the basket **ends the streak**; the
  next catch starts a new one.
- **Money:** a scored ball pays as before, when it goes in. A **caught** ball pays a **catch bonus** on top: its own value times the
  **combo multiplier** of the streak. The multiplier grows with the streak in steps (for example ×1, ×1.5, ×2 and so on) up to a cap.
  The steps and the cap live in `balance.json` and are tuned with the simulator.
- Catching is an upside, never a gate: a player who catches nothing still earns every hit, as before.
- A streak lives within one round; every round starts at zero.

### Upgrades

| Upgrade | Effect |
|---|---|
| Accuracy | Balls follow the perfect shot more closely, so more go in and they fall closer to the middle in the catch; the spread cone narrows |
| Fire rate | Balls are shot faster, with shorter breaks between shots |
| Income | Multiplier on money per hit (x1, x1.5, ...) |

### Sports

- Sports and order (decided 2026-11-15): **basketball** (basket), then **football** (goal), then **golf** (hole). Order follows target width: medium, wide, tiny.
- At the start the player **chooses one sport** and plays it. Version 1 ships **basketball only** (2026-11-15).
- Other sports are **unlocked later** with **Trophies** (2026-11-15), a small global currency earned in every sport at fixed milestones (upgrade tiers, new balls, best-round records). Trophies buy nothing else in version 1.
- **Each sport has its own money and its own upgrades.** They are separate.
- **Mastery bonus** (decided 2026-11-15): a sport with every upgrade card maxed gives **+10% income in every sport**, permanently. Trophies keep accruing in old sports. These are the reasons to go back.

### Ball types

- Different balls, from **very light** (worth almost nothing per hit) to **heavy** (worth much more per hit).
- Heavier balls **lower accuracy and fire rate**.
- So heavy balls only pay off once the player has upgraded accuracy and fire rate.
- **Ball comparison** (decided 2026-11-15): under each ball in the shop, one line, **"about $X per round"**, computed deterministically from the player's current stats and the ball's numbers.
- **Extreme volume is supported** (owner, 2026-11-15): many limbs, a high fire-rate level and a very light ball may put hundreds of balls in flight at once. The game must handle that smoothly: balls spread because they do not fly perfectly in line, they bounce off the rim, the backboard, the floor and the walls, and they go everywhere. That chaos is a feature, even when it is not the best way to earn.

### Characters (multi-limb) (updated 2026-11-15)

- **Characters are per sport** (owner, 2026-11-15). Each sport has its own character line, bought with that sport's money.
- The character uses **the body part the sport uses**: arms in basketball and golf, **feet in football**. Every sport starts with **one** of that limb: one arm shooting, or one foot kicking.
- Unlockable characters add **more of that limb**: 1, then 2 at the same time, then 3, then 4, and so on. Extra arms shoot; extra feet kick.
- **No fixed maximum** (owner, 2026-11-15, round 2). Limbs are **procedural**: the character is drawn by code, and a limb-placement algorithm attaches each new limb so that it looks roughly natural (shoulders and hips first, then along the torso and back, alternating sides). New limbs never need new art, so the count can scale as far as the economy and the phone allow. A soft performance cap lives in `balance.json` and is raised when devices prove it.
- Each limb can be given a **different ball type**, or all limbs can use the same ball.
- All limbs shoot at the **same aim point** (the middle of the hoop since 2026-12-09), each from its own place on the body, so the shots converge (lead decision 2026-11-16, replacing "parallel": seen from behind, parallel shots from the outer limbs could never reach the basket, so extra limbs would have been extra misses). **Spacing** (decided 2026-11-15): 0.35 × target width per sport, with the whole group's span capped at a fraction of the field width so that many limbs squeeze closer together instead of shooting off-screen.
- A new character works like a big fire-rate boost. This is intended: it is a **progression spike** that speeds the game up again when progress feels slow (dopamine moment).
- The limbs should be **funny when the player first sees them**, not expected. They are never announced in text; see `docs/design-rules.md` section 8.

### Offline earnings (2026-11-15)

- A **small, capped** income while the app is closed: a fraction of the last round's income per minute away, capped (proposal: 2 hours). Shown on return, with an optional rewarded "double".
- Clock changes never pay the same time twice (high-water mark, as in `neural-tycoon`).
- The last round's income for offline earnings counts the hits only, not the catch bonuses (lead decision 2026-12-09): nobody catches
  while away.

### Hard mode (2026-11-15)

- A separate mode per sport with **obstacles** and a higher reward. Obstacles exist **only** here.
- Unlocked at **mastery** of the sport (all cards maxed); pays **×3 income** (decided 2026-11-15).
- **Not in version 1.**

### Technology (2026-11-15)

- Expo (same SDK line as `neural-tycoon`), React Native Skia for the scene, Reanimated for interface motion, Zustand store, a pure TypeScript engine for ballistics and economy, Jest tests, a pacing simulator over the real engine.
- No physics library in version 1; see `docs/open-decisions.md` item 14 for the reasoning and the escape hatch.

### Store and marketing (2026-11-15)

- Icon, name, subtitle and the first three screenshots never show more than one limb. Later screenshots may show a silhouette with a "?".
- Short-form video ads **may show the limb reveal** after launch (decided 2026-11-15).

### Version 1 scope (2026-11-15)

| In | Out |
|---|---|
| Basketball, one gym, a basket that stands still and is a portal, the catch scene with combos (2026-12-09) | other sports, Trophies spending, mastery bonus |
| 3 balls: foam, regulation, medicine | special balls |
| Characters with 1 and 2 arms; 3 and 4 in the first update if time allows | arms 5 and up |
| The 3 upgrades with pips and a spread cone | hard mode, obstacles, other combos, prestige |
| Round result over the play button, with commentator line | leaderboards, accounts |
| Small offline earnings | daily rewards, notifications |
| Rewarded offers on the left (owner, 2026-11-22): an income boost (each ad adds 10 minutes of ×2 income, stacking up to 2 hours) and the "double" of the offline money; one remove-ads purchase (around $2.99, makes the offers free) | interstitials, other purchases |
| Settings: sound, haptics, restore purchases, privacy | everything else |

---

## Part 2: Open — still to decide

New questions go here as a table row with a proposal in `docs/open-decisions.md`, and the owner decides.

| # | Topic | Question | Notes / options discussed |
|---|---|---|---|
| 20 | Catch upgrades | Should the catch get upgrades of its own (a wider catch basket, a light magnet)? | Owner, 2026-12-09: later, as its own decision. Not in the first build of the portal round. Proposal in `docs/open-decisions.md` item 20. |
