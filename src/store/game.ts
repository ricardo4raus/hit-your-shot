/**
 * CONTRACT FILE. Owned by the lead.
 * The game store: holds GameState and the live round, runs the round clock, resolves shots, saves, and exposes every player action.
 *
 * Rules for UI code:
 * - Read with narrow selectors: `useGame((s) => s.state.sports[s.state.currentSport].money)`. Never select whole objects in components
 *   that render often.
 * - The aim is NOT React state. The play field writes it with `setAim(yaw)` every frame; the store reads it when a limb fires.
 * - Shots arrive through `onShots` in store/shotBus.ts, never through React state.
 * - Call actions through `useGame.getState().actions.xxx(...)`. Every action returns `{ ok }` or `{ ok: false, error }`.
 * - Nothing can be bought while a round plays (`between_rounds_only`); the UI disables the buttons and the store refuses anyway.
 * - Animations and toasts react to events: `useGameEvent` from store/events.ts.
 * - The portal round (owner 2026-12-09, docs/game-design.md "Round flow"), when balance.catch.enabled: while `phase` is 'playing',
 *   `stage` runs 'shoot' (the limbs fire for round.seconds), 'portal' (waiting for catch.portalOpensAt: the later of the end of the
 *   shoot and the last hit, plus a beat), then 'catch'. In the catch the play field swooshes into the catch scene, plays `catchPlan`
 *   on its own clock (`catchClock`: catch time = (pausedAt || now) − startMs, in ms), judges each drop with engine.isCaught when it
 *   reaches the basket, and reports the results in order with `reportCatch`. The store pays the bonuses, keeps `combo`, and ends the
 *   round once every drop is judged and catch time reaches catchPlan.endsAt (or a grace period later, counting the rest as dropped).
 *   With no hit, or with the catch off, the round ends after the shoot as before.
 * - Leaving the app (background) during a round settles it at once: the fired shots that score pay, the balls not caught count as
 *   dropped, and the round does not become the offline basis. 'inactive' (Control Center, a banner) pauses the portal and the catch.
 * - Offers (owner 2026-11-22): rewarded-ad cards that pop in on the left between rounds and stack from the top (`offers`, oldest first).
 *   A "boost" offer adds balance.ads.boostMinutes of ×boostMult income per ad, stacking to the cap; an "offlineDouble" offer doubles the
 *   money from while the app was closed. Each offer goes away after balance.ads.offerSeconds (`until`); the UI calls `dropOffer` then.
 */
import { AppState, type AppStateStatus } from 'react-native';
import { create } from 'zustand';

import { pickLine, situationFor } from '@/content/commentary';
import * as E from '@/engine';
import type { Balance, BallId, GameState, Rng, RoundState, SportId, UpgradeId } from '@/engine';
import { services } from '@/services';
import { cancelMoneyPulses, heavyHaptic, mediumHaptic, pulseMoneyAt, setHapticsGetter, tickHaptic } from '@/ui/feedback';

import { emitGameEvents } from './events';
import { clearShots, flushShots, pushShot } from './shotBus';

export const balance: Balance = E.defaultBalance;

export type ActionStatus = { ok: true } | { ok: false; error: string };

export type Phase = 'idle' | 'playing' | 'result';

/** The part of a playing round (portal round, 2026-12-09). Meaningful only while phase is 'playing'. */
export type Stage = 'shoot' | 'portal' | 'catch';

/** The catch scene's clock in wall ms. Catch time (s) = ((pausedAt || Date.now()) − startMs) / 1000. startMs moves on a resume. */
export interface CatchClock {
  startMs: number;
  /** Wall time the catch was paused ('inactive'); 0 while it runs. */
  pausedAt: number;
}

export interface RoundResultView {
  /** Hits and catch bonuses together. */
  money: number;
  /** The catch bonuses within money. */
  bonus: number;
  bestCombo: number;
  shots: number;
  hits: number;
  newBest: boolean;
  line: string;
  doubled: boolean;
}

export interface OfflineView {
  money: number;
  seconds: number;
  canDouble: boolean;
}

export type OfferKind = 'boost' | 'offlineDouble';

/** A rewarded-ad offer card. `until` is the wall time (ms) it goes away. */
export interface Offer {
  id: number;
  kind: OfferKind;
  until: number;
}

const TICK_MS = 1000 / 30;
/** The catch ends at the latest this long after catchPlan.endsAt, even if the play field never reported (drops count as dropped). */
const CATCH_GRACE_SEC = 1.5;
const CATCH_HAPTIC_MIN_GAP_MS = 90;
const SAVE_EVERY_MS = 5000;
const HIT_HAPTIC_MIN_GAP_MS = 120;
const TWO_PI = 2 * Math.PI;

/** The round time just before `end`: every shot scheduled before the end is due at it (E.dueShots fires only while t < end). */
function lastShotTime(end: number): number {
  return end - Math.max(Number.EPSILON, end * Number.EPSILON * 2);
}
/** Owner decision 2026-11-15: the round is for shooting, the pause after it is for buying. */
const BETWEEN_ROUNDS_ONLY: ActionStatus = { ok: false, error: 'between_rounds_only' };

export interface GameActions {
  init(): void;
  /** Starts a round in the current sport. No-op while one is playing. */
  startRound(): ActionStatus;
  /** Called from the play field on every drag frame. Yaw in radians, 0 = straight at the target, positive = right. Ignored in the portal round. */
  setAim(yaw: number): void;
  /**
   * The catch scene's judgments: flat pairs [index, caught (1) or dropped (0), ...]. They are applied in index order from the next
   * unjudged drop; a gap stops the batch (the rest waits for a later report or counts as dropped after the grace period). Drops already
   * judged and unknown indexes are ignored. Only during the catch stage.
   */
  reportCatch(pairs: readonly number[]): void;
  /** Dismisses the round result without starting a round (a sport switch, for example). */
  dismissResult(): void;
  buyUpgrade(id: UpgradeId): ActionStatus;
  buyBall(id: BallId): ActionStatus;
  assignLimbBall(limb: number, id: BallId): ActionStatus;
  assignAllLimbs(id: BallId): ActionStatus;
  buyCharacter(): ActionStatus;
  unlockSport(id: SportId): ActionStatus;
  selectSport(id: SportId): ActionStatus;
  /** Shows the ad for an offer (free with removeAds) and pays it: more boost time, or the offline double. */
  takeOffer(id: number): Promise<ActionStatus>;
  /** An offer ran out or was waved away. An offline double that goes away is gone for good. */
  dropOffer(id: number): void;
  /** Shows the ad and doubles the pending offline payout. */
  watchOfflineDouble(): Promise<ActionStatus>;
  dismissOffline(): void;
  buyRemoveAds(): Promise<ActionStatus>;
  restorePurchases(): Promise<{ ok: boolean; restored: number }>;
  setSetting(key: keyof GameState['settings'], value: boolean): void;
  resetGame(): void;
  /**
   * Development builds only (`__DEV__`, the test panel in settings; docs/dev-notes.md "Test panel"). Plays a whole round at once: the
   * same shots, money, result, offers and save as a live round, but resolved in one go without the clock or the animation. `aimAt`
   * gives the yaw for the shots fired at round time t; `catcher` (portal round) says for each drop whether it is caught, in order
   * (default: none caught). Refused in release builds and whenever startRound would refuse.
   */
  devPlayRoundNow(aimAt: (state: GameState, round: RoundState, t: number) => number, catcher?: (plan: E.CatchPlan) => boolean[]): ActionStatus;
  /** Development builds only: adds money to the current sport. */
  devAddMoney(amount: number): ActionStatus;
}

export interface GameStore {
  ready: boolean;
  state: GameState;
  phase: Phase;
  round: RoundState | null;
  /** The part of the playing round; 'shoot' when not playing. */
  stage: Stage;
  /** The catch's drops, set when the catch starts; null otherwise (and after the round). */
  catchPlan: E.CatchPlan | null;
  catchClock: CatchClock;
  /** Catches in a row in the running catch. */
  combo: number;
  /** Seconds left in the live round's shoot, updated every tick (cheap to select: a number). */
  secondsLeft: number;
  /** Money of the live round (hits and catch bonuses), updated every tick. */
  roundMoney: number;
  result: RoundResultView | null;
  offline: OfflineView | null;
  /** Rewarded-ad offers on the left, oldest (top) first. */
  offers: Offer[];
  /** An ad is being shown. */
  busy: boolean;
  actions: GameActions;
}

/** The 30 Hz round clock runs only while a round is playing; the slow loop saves while idle. */
let fastLoop: ReturnType<typeof setInterval> | null = null;
let slowLoop: ReturnType<typeof setInterval> | null = null;
let appStateSub: { remove(): void } | null = null;
let aim = 0;
let roundRng: Rng = E.createRng(1);
let lastSaveAt = 0;
let lastHitHapticAt = 0;
let limbsAtLastRound = 0;
let lastCatchHapticAt = 0;
/** The scored balls of the running round, in firing order, for the catch plan. Reset at each round start. */
let scored: E.ScoredBall[] = [];
let catchState: E.CatchState = E.createCatch();
/** Wall time the portal or the catch was paused by 'inactive'; 0 while they run. */
let pausedAt = 0;
/** The app is 'inactive' (Control Center, a banner) right now; set even during the shoot, so a portal or catch that starts then waits. */
let appInactive = false;
/** Wall ms the portal stage spent paused; the portal opens that much later, so the beat before the swoosh is never lost. */
let portalShiftMs = 0;
let nextOfferId = 1;
/** Development only: this store was replaced by fast refresh and must not save any more (see the dispose at the end of the file). */
let disposed = false;
const usedLines = new Set<string>();
let lastLine: string | null = null;

function loadState(now: number): GameState {
  for (const read of [() => services.save.load(), () => services.save.loadBackup()]) {
    try {
      const raw = read();
      if (!raw) continue;
      const parsed = E.deserialize(raw, balance);
      if (parsed) return parsed;
    } catch (e) {
      console.warn('save slot unreadable', e);
    }
  }
  return E.createInitialState(balance, now);
}

export const useGame = create<GameStore>((set, get) => {
  function apply(result: E.ActionResult): ActionStatus {
    if (!result.ok) {
      services.audio.play('error');
      return { ok: false, error: result.error };
    }
    set({ state: result.state });
    emitGameEvents(result.events);
    return { ok: true };
  }

  /** Adds an offer at the bottom of the stack, unless one of that kind is already showing (then its time starts again). */
  function popOffer(kind: OfferKind, now: number): void {
    const until = now + balance.ads.offerSeconds * 1000;
    const offers = get().offers;
    if (offers.some((o) => o.kind === kind)) {
      set({ offers: offers.map((o) => (o.kind === kind ? { ...o, until } : o)) });
      return;
    }
    set({ offers: [...offers, { id: nextOfferId++, kind, until }] });
  }

  function removeOffers(kind: OfferKind): void {
    set({ offers: get().offers.filter((o) => o.kind !== kind) });
  }

  /** After an ad: offers whose time ran out while it played (their card's timer was refused then) go now. */
  function dropExpiredOffers(now: number): void {
    for (const o of get().offers) if (o.until <= now) get().actions.dropOffer(o.id);
  }

  /** Between rounds, once nothing covers the screen: the boost offer while one more step fits, the offline double while it is pending. */
  function popIdleOffers(now: number): void {
    if (get().offline) return;
    const state = get().state;
    if (state.offline.pendingDouble > 0) popOffer('offlineDouble', now);
    // A new player sees "DRAG TO AIM" first; the boost offer waits for the first finished round.
    if (state.sports[state.currentSport].roundsPlayed > 0 && E.canAddBoost(state, balance, now)) popOffer('boost', now);
  }

  /** The offline payout. A short absence pays nothing and keeps the double that is still waiting as an offer. */
  function payOffline(state: GameState, now: number): E.ActionResult {
    const res = E.applyOfflineEarnings(state, balance, now);
    if (!res.ok || res.events.some((e) => e.type === 'offlineEarned')) return res;
    return { ...res, state: { ...res.state, offline: state.offline } };
  }

  function saveNow(now: number): void {
    // An ad or purchase that ends after fast refresh replaced this store would otherwise write its stale state over the new one's.
    if (disposed) return;
    // touchClock records the time; clampBoost makes a boost bought under a clock set forward run down from the cap.
    const state = E.clampBoost(E.touchClock(get().state, now), balance, now);
    set({ state });
    services.save.save(E.serialize(state, now));
    lastSaveAt = now;
  }

  /** After a successful upgrade, ball or character purchase: Trophy milestones, sound, immediate save. */
  function afterPurchase(sound: 'buy' | 'footsteps'): void {
    const awarded = E.awardMilestones(get().state, balance, get().state.currentSport);
    set({ state: awarded.state });
    emitGameEvents(awarded.events);
    services.audio.play(sound);
    saveNow(Date.now());
  }

  /**
   * Settles the round with the catch so far. `complete` false = the player left: the offline basis stays, and the round ends quietly (no
   * sound, haptic or offer while the app leaves the screen).
   */
  function finishRound(round: RoundState, complete = true): void {
    const before = get().state;
    const plan = get().catchPlan;
    if (plan) catchState = E.dropRest(catchState, plan);
    const caught = catchState;
    const res = E.settleRound(before, balance, round, { bonus: caught.bonus, bestCombo: caught.bestCombo, complete });
    if (!res.ok) return;
    const sportId = round.sport;
    const sport = res.state.sports[sportId];
    const newBest = res.events.some((e) => e.type === 'newBest');
    const ballOfLimb0 = E.ballDefOf(balance, sportId, sport.limbBalls[0] ?? '');
    const heavy = ballOfLimb0 ? ballOfLimb0.accuracyPenaltyDeg >= balance.commentary.heavyBallPenaltyDeg : false;
    const situation = situationFor(
      {
        shots: round.shots,
        hits: round.hits,
        newBest,
        limbs: sport.limbs,
        limbKind: balance.sports[sportId].limb,
        firstRoundWithLimbs: sport.limbs !== limbsAtLastRound && sport.limbs > 1,
        heavyBall: heavy,
      },
      balance.commentary.manyBallsShots,
    );
    if (newBest && complete) mediumHaptic();
    // The round's phase stays with the finished round so the play field keeps a still target (golf) where it was.
    stopFastLoop();
    limbsAtLastRound = sport.limbs;
    const [roll, withRoll] = E.rollFromState(res.state);
    const line = pickLine(situation, usedLines, lastLine, () => roll);
    usedLines.add(line);
    lastLine = line;
    set({
      state: withRoll,
      phase: 'result',
      round: { ...round, finished: true },
      stage: 'shoot',
      catchPlan: null,
      combo: 0,
      secondsLeft: 0,
      roundMoney: round.money + caught.bonus,
      result: {
        money: round.money + caught.bonus,
        bonus: caught.bonus,
        bestCombo: caught.bestCombo,
        shots: round.shots,
        hits: round.hits,
        newBest,
        line,
        doubled: round.doubled,
      },
    });
    scored = [];
    catchState = E.createCatch();
    pausedAt = 0;
    portalShiftMs = 0;
    emitGameEvents(res.events);
    const now = Date.now();
    if (complete) {
      services.audio.play(newBest ? 'newBest' : 'roundEnd');
      if (E.canAddBoost(get().state, balance, now)) popOffer('boost', now);
    }
    saveNow(now);
  }

  function stopFastLoop(): void {
    if (fastLoop) {
      clearInterval(fastLoop);
      fastLoop = null;
    }
  }

  function startFastLoop(): void {
    if (!fastLoop) fastLoop = setInterval(onTick, TICK_MS);
  }

  /** A new round in the current sport, seeded from the state (the returned state has the roll taken). Sets the round rng. */
  function newRound(now: number): { seeded: GameState; round: RoundState } {
    const [seed, seeded] = E.rollFromState(get().state);
    roundRng = E.createRng(Math.floor(seed * 4294967296));
    let round = E.createRound(seeded, balance, now, roundRng);
    // A moving target keeps its phase continuous with the idle motion the play field shows, so nothing jumps when the round starts:
    // the idle motion is sin(2π · wallSeconds / period), so the round's phase is that same angle at startedAt.
    const motion = balance.sports[round.sport].target.motion;
    if (motion.periodSec > 0) round = { ...round, targetPhase: ((TWO_PI * (now / 1000)) / motion.periodSec) % TWO_PI };
    // The boost pays the whole round when it runs at the start, even if it runs out during the round.
    const doubled = E.boostActive(seeded, balance, now);
    return { seeded, round: { ...round, doubled } };
  }

  /** Ends a live round without pay: the tick failed, or the game was reset. */
  function abandonRound(): void {
    clearShots();
    cancelMoneyPulses();
    stopFastLoop();
    scored = [];
    catchState = E.createCatch();
    pausedAt = 0;
    portalShiftMs = 0;
    set({ phase: 'idle', round: null, stage: 'shoot', catchPlan: null, combo: 0, secondsLeft: 0, roundMoney: 0 });
  }

  /** Resolves the shots due at round time t and records them; collects the scored balls for the catch. */
  function fireDue(
    state: GameState,
    round: RoundState,
    t: number,
    yawAt: (r: RoundState) => number,
    toScene: boolean,
  ): { round: RoundState; hitNow: boolean } {
    const due = E.dueShots(round, state, balance, t);
    let r = due.round;
    let hitNow = false;
    if (due.limbs.length === 0) return { round: r, hitNow };
    // The yaw is asked once per tick with shots due, after dueShots, as the loop always did.
    const yaw = yawAt(r);
    const collect = balance.catch.enabled;
    for (const limb of due.limbs) {
      const input = E.shotInputFor(state, balance, r, limb, yaw, t);
      const result = E.resolveShot(input, roundRng, balance);
      result.limb = limb;
      r = E.recordShot(r, result);
      if (toScene) pushShot(result);
      if (result.hit) {
        hitNow = true;
        if (collect) scored.push({ eventSec: result.eventSec, cross: result.cross, value: result.value, radius: result.radius, ballId: result.ballId });
      }
    }
    return { round: r, hitNow };
  }

  /** The shoot is over: the catch when something scored and the catch is on, otherwise the round ends as before. */
  function afterShoot(round: RoundState): void {
    if (!balance.catch.enabled || round.hits === 0) {
      finishRound(round);
      return;
    }
    set({ stage: 'portal', secondsLeft: 0 });
  }

  /** Starts the catch; when the app is inactive right now, it starts paused. */
  function startCatch(now: number): void {
    catchState = E.createCatch();
    pausedAt = appInactive ? now : 0;
    set({ stage: 'catch', catchPlan: E.planCatch(scored, balance), catchClock: { startMs: now, pausedAt }, combo: 0 });
  }

  function onTick(): void {
    const { phase, round, state, stage } = get();
    if (phase !== 'playing' || !round || round.finished) {
      stopFastLoop();
      return;
    }
    const now = Date.now();
    try {
      if (stage === 'portal') {
        if (appInactive) {
          if (pausedAt === 0) pausedAt = now;
          return;
        }
        if ((now - round.startedAt - portalShiftMs) / 1000 >= E.portalOpensAt(round, balance)) startCatch(now);
        return;
      }
      if (stage === 'catch') {
        const plan = get().catchPlan;
        if (!plan || pausedAt !== 0) return;
        const ct = (now - get().catchClock.startMs) / 1000;
        const allJudged = catchState.judged >= plan.drops.length;
        if ((allJudged && ct >= plan.endsAt) || ct >= plan.endsAt + CATCH_GRACE_SEC) finishRound(round);
        return;
      }
      const t = (now - round.startedAt) / 1000;
      if (t >= round.seconds) {
        // A late tick (the timers wait on the UI thread, which can stall for seconds on a slow device) still fires every shot that was
        // due before the end: without this a round whose first tick came after the shoot had no shots at all.
        // A backlog over the per-tick cap takes more ticks: the shoot ends on the first late tick that fires fewer.
        const late = fireDue(state, round, lastShotTime(round.seconds), () => (balance.catch.enabled ? 0 : aim), true).round;
        flushShots();
        if (late !== round) set({ round: late, roundMoney: late.money });
        if (late.shots - round.shots >= balance.physics.maxShotsPerTick) return;
        afterShoot(late);
        return;
      }
      const fired = fireDue(state, round, t, () => (balance.catch.enabled ? 0 : aim), true);
      const r = fired.round;
      const hitNow = fired.hitNow;
      if (hitNow && now - lastHitHapticAt > HIT_HAPTIC_MIN_GAP_MS) {
        tickHaptic();
        lastHitHapticAt = now;
      }
      flushShots();
      set({ round: r, secondsLeft: Math.max(0, round.seconds - t), roundMoney: r.money });
    } catch (err) {
      // A failing tick must not red-box 30 times a second with the round stuck. The round is abandoned; the state is untouched.
      console.warn('round tick failed, round abandoned', err);
      abandonRound();
    }
  }

  function onSlowTick(): void {
    const now = Date.now();
    if (get().phase !== 'playing' && now - lastSaveAt > SAVE_EVERY_MS) saveNow(now);
  }

  function onAppState(next: AppStateStatus): void {
    const now = Date.now();
    if (next === 'inactive') {
      // Control Center, a notification banner, the app switcher: the shoot keeps running, the portal and the catch wait (nothing may
      // drop while the player cannot see it), the save is refreshed.
      // A portal or catch that starts while inactive (Control Center pulled down during the shoot) waits too: appInactive.
      appInactive = true;
      const { phase, stage } = get();
      if (phase === 'playing' && stage !== 'shoot' && pausedAt === 0) {
        pausedAt = now;
        if (stage === 'catch') set({ catchClock: { ...get().catchClock, pausedAt: now } });
      }
      saveNow(now);
      return;
    }
    if (next === 'active') {
      appInactive = false;
      if (pausedAt !== 0) {
        const stage = get().stage;
        const clock = get().catchClock;
        if (stage === 'catch') set({ catchClock: { startMs: clock.startMs + (now - pausedAt), pausedAt: 0 } });
        else if (stage === 'portal') portalShiftMs += now - pausedAt;
        pausedAt = 0;
      }
      const res = payOffline(get().state, now);
      if (res.ok) {
        set({ state: res.state });
        emitGameEvents(res.events);
        const earned = res.events.find((e) => e.type === 'offlineEarned');
        if (earned && earned.type === 'offlineEarned') {
          // A new payout replaces the one an old offer would have doubled.
          removeOffers('offlineDouble');
          set({ offline: { money: earned.money, seconds: earned.seconds, canDouble: true } });
        }
      }
    } else {
      appInactive = false;
      // Background: a live round is settled at once (2026-12-09): the fired shots that score pay, balls not caught count as dropped,
      // and the round does not become the offline basis. Then the clock is touched and the game saved.
      const { phase, round } = get();
      if (phase === 'playing' && round && !round.finished) {
        clearShots();
        cancelMoneyPulses();
        finishRound(round, false);
      }
      saveNow(now);
    }
  }

  return {
    ready: false,
    state: E.createInitialState(balance, 0),
    phase: 'idle',
    round: null,
    stage: 'shoot',
    catchPlan: null,
    catchClock: { startMs: 0, pausedAt: 0 },
    combo: 0,
    secondsLeft: 0,
    roundMoney: 0,
    result: null,
    offline: null,
    offers: [],
    busy: false,
    actions: {
      init() {
        if (get().ready) return;
        const now = Date.now();
        let state = loadState(now);
        const res = payOffline(state, now);
        let offline: OfflineView | null = null;
        if (res.ok) {
          state = res.state;
          const earned = res.events.find((e) => e.type === 'offlineEarned');
          if (earned && earned.type === 'offlineEarned') offline = { money: earned.money, seconds: earned.seconds, canDouble: true };
        }
        limbsAtLastRound = state.sports[state.currentSport].limbs;
        setHapticsGetter(() => get().state.settings.haptics);
        services.audio.setEnabled(state.settings.sound);
        set({ state, ready: true, offline });
        popIdleOffers(now);
        if (!slowLoop) slowLoop = setInterval(onSlowTick, SAVE_EVERY_MS);
        if (!appStateSub) appStateSub = AppState.addEventListener('change', onAppState);
        saveNow(now);
      },

      startRound() {
        const { phase, busy, offline } = get();
        if (phase === 'playing' || busy || offline) return { ok: false, error: 'invalid' };
        clearShots();
        scored = [];
        catchState = E.createCatch();
        pausedAt = 0;
        portalShiftMs = 0;
        const { seeded, round } = newRound(Date.now());
        set({
          state: seeded,
          phase: 'playing',
          round,
          stage: 'shoot',
          catchPlan: null,
          combo: 0,
          secondsLeft: round.seconds,
          roundMoney: 0,
          result: null,
        });
        startFastLoop();
        return { ok: true };
      },

      setAim(yaw) {
        if (Number.isFinite(yaw)) aim = yaw;
      },

      reportCatch(pairs) {
        const { phase, stage, catchPlan, round } = get();
        if (phase !== 'playing' || stage !== 'catch' || !catchPlan || !round) return;
        let paid = 0;
        let anyCaught = false;
        // Judged in index order whatever order the batch has; unknown indexes and drops already judged are skipped.
        const verdicts = new Map<number, boolean>();
        for (let i = 0; i + 1 < pairs.length; i += 2) {
          const index = pairs[i] as number;
          if (Number.isInteger(index) && index >= catchState.judged && !verdicts.has(index)) verdicts.set(index, pairs[i + 1] === 1);
        }
        for (let index = catchState.judged; verdicts.has(index); index = catchState.judged) {
          const drop = catchPlan.drops[index];
          if (!drop) break;
          const judged = E.judgeDrop(catchState, drop, verdicts.get(index) === true, balance);
          catchState = judged.state;
          paid += judged.bonus;
          if (judged.bonus > 0) anyCaught = true;
        }
        const now = Date.now();
        if (anyCaught && now - lastCatchHapticAt > CATCH_HAPTIC_MIN_GAP_MS) {
          tickHaptic();
          lastCatchHapticAt = now;
        }
        set({ combo: catchState.combo, roundMoney: round.money + catchState.bonus });
        if (paid > 0) pulseMoneyAt(now);
      },

      dismissResult() {
        if (get().phase === 'result') set({ phase: 'idle', result: null, round: null });
      },

      buyUpgrade(id) {
        if (get().phase === 'playing') return BETWEEN_ROUNDS_ONLY;
        const status = apply(E.buyUpgrade(get().state, balance, id));
        if (status.ok) afterPurchase('buy');
        return status;
      },

      buyBall(id) {
        if (get().phase === 'playing') return BETWEEN_ROUNDS_ONLY;
        const status = apply(E.buyBall(get().state, balance, id));
        if (status.ok) afterPurchase('buy');
        return status;
      },

      assignLimbBall(limb, id) {
        if (get().phase === 'playing') return BETWEEN_ROUNDS_ONLY;
        const status = apply(E.assignLimbBall(get().state, balance, limb, id));
        if (status.ok) saveNow(Date.now());
        return status;
      },

      assignAllLimbs(id) {
        if (get().phase === 'playing') return BETWEEN_ROUNDS_ONLY;
        const status = apply(E.assignAllLimbs(get().state, balance, id));
        if (status.ok) saveNow(Date.now());
        return status;
      },

      buyCharacter() {
        if (get().phase === 'playing') return BETWEEN_ROUNDS_ONLY;
        const status = apply(E.buyCharacter(get().state, balance));
        if (status.ok) {
          heavyHaptic();
          afterPurchase('footsteps');
        }
        return status;
      },

      unlockSport(id) {
        const status = apply(E.unlockSport(get().state, balance, id));
        if (status.ok) saveNow(Date.now());
        return status;
      },

      selectSport(id) {
        if (get().phase === 'playing') return { ok: false, error: 'invalid' };
        const status = apply(E.selectSport(get().state, balance, id));
        if (status.ok) {
          limbsAtLastRound = get().state.sports[id].limbs;
          // The offline double pays the sport it was earned in; switching drops it.
          removeOffers('offlineDouble');
          const s = get().state;
          set({ phase: 'idle', result: null, round: null, state: { ...s, offline: { ...s.offline, pendingDouble: 0 } } });
          saveNow(Date.now());
        }
        return status;
      },

      async takeOffer(id) {
        const { busy, phase, offers } = get();
        const offer = offers.find((o) => o.id === id);
        if (!offer || busy || phase === 'playing') return { ok: false, error: 'invalid' };
        if (offer.kind === 'offlineDouble') {
          const status = await get().actions.watchOfflineDouble();
          if (status.ok) removeOffers('offlineDouble');
          return status;
        }
        if (!E.canAddBoost(get().state, balance, Date.now())) {
          removeOffers('boost');
          return { ok: false, error: 'not_available' };
        }
        set({ busy: true });
        try {
          if (!get().state.removeAds) {
            const result = await services.ads.showRewarded('boost');
            if (!result.rewarded) return { ok: false, error: 'not_available' };
          }
          const now = Date.now();
          const status = apply(E.addBoost(get().state, balance, now));
          if (status.ok) {
            services.audio.play('buy');
            // The offer stays while one more step fits, with its time started again, so ads can be stacked one after another.
            if (E.canAddBoost(get().state, balance, now)) popOffer('boost', now);
            else removeOffers('boost');
            saveNow(now);
          }
          return status;
        } finally {
          set({ busy: false });
          dropExpiredOffers(Date.now());
        }
      },

      dropOffer(id) {
        const offer = get().offers.find((o) => o.id === id);
        // While an ad plays (busy) the offer it pays must stay: dropping the double then would make the watched ad pay nothing.
        // dropExpiredOffers runs when the ad is over.
        if (!offer || get().busy) return;
        set({ offers: get().offers.filter((o) => o.id !== id) });
        if (offer.kind === 'offlineDouble') {
          const s = get().state;
          set({ state: { ...s, offline: { ...s.offline, pendingDouble: 0 } } });
          saveNow(Date.now());
        }
      },

      async watchOfflineDouble() {
        const { state, busy } = get();
        if (busy) return { ok: false, error: 'invalid' };
        if (state.offline.pendingDouble <= 0) return { ok: false, error: 'not_available' };
        set({ busy: true });
        try {
          if (!state.removeAds) {
            const result = await services.ads.showRewarded('offline_double');
            if (!result.rewarded) return { ok: false, error: 'not_available' };
          }
          const status = apply(E.claimOfflineDouble(get().state, balance));
          if (status.ok) {
            set({ offline: null });
            removeOffers('offlineDouble');
            popIdleOffers(Date.now());
            saveNow(Date.now());
          }
          return status;
        } finally {
          set({ busy: false });
          dropExpiredOffers(Date.now());
        }
      },

      dismissOffline() {
        // "Keep" closes the panel; the double waits as an offer on the left until it runs out.
        set({ offline: null });
        popIdleOffers(Date.now());
      },

      async buyRemoveAds() {
        if (get().state.removeAds) return { ok: false, error: 'already_owned' };
        const res = await services.purchases.buy(balance.shop.removeAdsProductId);
        if (!res.ok) return { ok: false, error: res.error ?? 'failed' };
        const status = apply(E.buyRemoveAds(get().state));
        if (status.ok) saveNow(Date.now());
        return status;
      },

      async restorePurchases() {
        try {
          const items = await services.purchases.restore();
          let restored = 0;
          for (const item of items) {
            if (item.productId === balance.shop.removeAdsProductId && !get().state.removeAds) {
              if (apply(E.buyRemoveAds(get().state)).ok) restored++;
            }
          }
          if (restored > 0) saveNow(Date.now());
          return { ok: true, restored };
        } catch {
          return { ok: false, restored: 0 };
        }
      },

      setSetting(key, value) {
        const state = get().state;
        set({ state: { ...state, settings: { ...state.settings, [key]: value } } });
        if (key === 'sound') services.audio.setEnabled(value);
        saveNow(Date.now());
      },

      resetGame() {
        abandonRound();
        services.save.clear();
        const now = Date.now();
        const state = E.createInitialState(balance, now);
        usedLines.clear();
        lastLine = null;
        limbsAtLastRound = 1;
        set({ state, phase: 'idle', round: null, result: null, offline: null, offers: [], secondsLeft: 0, roundMoney: 0 });
        services.save.save(E.serialize(state, now));
      },

      devPlayRoundNow(aimAt, catcher) {
        if (!__DEV__) return { ok: false, error: 'invalid' };
        const { phase, busy, offline } = get();
        if (phase === 'playing' || busy || offline) return { ok: false, error: 'invalid' };
        clearShots();
        scored = [];
        catchState = E.createCatch();
        pausedAt = 0;
        portalShiftMs = 0;
        const before = get().state;
        const { seeded, round: start } = newRound(Date.now());
        // The live round's loop (onTick), with round time stepped instead of read from the clock and no shots sent to the play field.
        let round = start;
        try {
          for (let t = 0; t < round.seconds; t += TICK_MS / 1000) {
            round = fireDue(seeded, round, t, (r) => (balance.catch.enabled ? 0 : aimAt(seeded, r, t)), false).round;
          }
          // The catch, judged by `catcher` instead of the play field.
          if (balance.catch.enabled && round.hits > 0) {
            const plan = E.planCatch(scored, balance);
            const caught = catcher ? catcher(plan) : [];
            for (const drop of plan.drops) catchState = E.judgeDrop(catchState, drop, caught[drop.index] === true, balance).state;
          }
        } catch (err) {
          // Like a failing live tick: no pay, and the state stays as it was before the round.
          console.warn('instant round failed', err);
          scored = [];
          catchState = E.createCatch();
          set({ state: before });
          return { ok: false, error: 'failed' };
        }
        set({ state: seeded });
        finishRound(round);
        return get().phase === 'result' ? { ok: true } : { ok: false, error: 'invalid' };
      },

      devAddMoney(amount) {
        if (!__DEV__ || !(amount > 0) || !Number.isFinite(amount)) return { ok: false, error: 'invalid' };
        if (get().phase === 'playing') return BETWEEN_ROUNDS_ONLY;
        const s = get().state;
        const id = s.currentSport;
        set({ state: { ...s, sports: { ...s.sports, [id]: { ...s.sports[id], money: s.sports[id].money + amount } } } });
        saveNow(Date.now());
        return { ok: true };
      },
    },
  };
});

// Development only: fast refresh runs this file again after an edit, and that makes a new store. The old store's timers would keep running and
// its save loop would write its stale state over the new store's progress every few seconds, so they stop when the old module goes.
if (__DEV__) {
  (module as unknown as { hot?: { dispose(callback: () => void): void } }).hot?.dispose(() => {
    disposed = true;
    if (fastLoop) clearInterval(fastLoop);
    if (slowLoop) clearInterval(slowLoop);
    appStateSub?.remove();
    fastLoop = null;
    slowLoop = null;
    appStateSub = null;
  });
}

/** Selector helpers for components. */
export const selectSport = (s: GameStore) => s.state.sports[s.state.currentSport];
/** Banked money plus what the live round has earned so far (hits and catch bonuses), so the money box moves during a round. */
export const selectMoney = (s: GameStore) => s.state.sports[s.state.currentSport].money + (s.phase === 'playing' ? s.roundMoney : 0);
export const selectSportId = (s: GameStore) => s.state.currentSport;
