/**
 * MODULE: catch. docs/game-design.md "Round flow", "Where a ball falls", "The catch basket", "Combos" (owner 2026-12-09).
 * The portal round's second half: the balls that scored in the shoot fall out of a portal in their scoring order, at the lane where
 * they went through the target, and the player catches them with a basket for a combo bonus.
 *
 * Rules:
 * - crossLane(cross, balance): cross / catch.crossingHalfWidthM, clamped to [-1, 1]. Non-finite input → 0.
 * - portalOpensAt(round, balance): round time the swoosh starts = max(round.seconds, round.lastHitSec) + catch.portalDelaySec.
 * - planCatch(scored, balance): the balls sorted by eventSec (ties keep their input order), index = place in that order.
 *   Gaps between eventSecs are kept; when the span (last − first) exceeds catch.maxSeconds every gap shrinks by maxSeconds / span.
 *   dropAt = catch.firstDropDelaySec + (eventSec − first) × factor; landAt = dropAt + catch.fallSec.
 *   endsAt = last landAt + catch.endPauseSec, or firstDropDelaySec with no balls. Input is not mutated.
 * - comboMult(count, balance): the mult of the last combo step with from <= count; 0 for count < 1.
 * - isCaught(lane, basket, halfWidth): |lane − basket| <= halfWidth (pass catch.basketHalfWidth). Worklet-safe (the UI judges with it every frame).
 * - judgeDrop(c, drop, caught, balance): drops must be judged in order (drop.index === c.judged, else the state comes back unchanged
 *   with bonus 0). Caught: combo + 1, bestCombo, caught + 1, bonus += drop.value × comboMult(new combo). Dropped: combo 0, dropped + 1.
 *   Returns the new state and this drop's bonus. Never mutates.
 * - dropRest(c, plan): every drop not judged yet counts as dropped (the player left, or the UI never reported).
 *
 * May import only: ./types, ./balance.
 */
import type { Balance } from './balance';
import type { CatchPlan, CatchState, Drop, RoundState, ScoredBall } from './types';

export function crossLane(cross: number, balance: Balance): number {
  if (!Number.isFinite(cross)) return 0;
  const lane = cross / balance.catch.crossingHalfWidthM;
  return lane > 1 ? 1 : lane < -1 ? -1 : lane;
}

export function portalOpensAt(round: RoundState, balance: Balance): number {
  return Math.max(round.seconds, round.lastHitSec) + balance.catch.portalDelaySec;
}

export function planCatch(scored: readonly ScoredBall[], balance: Balance): CatchPlan {
  const c = balance.catch;
  if (scored.length === 0) return { drops: [], endsAt: c.firstDropDelaySec };
  const order = scored.map((_, i) => i);
  order.sort((a, b) => scored[a]!.eventSec - scored[b]!.eventSec || a - b);
  const first = scored[order[0]!]!.eventSec;
  const span = scored[order[order.length - 1]!]!.eventSec - first;
  const factor = span > c.maxSeconds ? c.maxSeconds / span : 1;
  const drops: Drop[] = new Array(order.length);
  for (let k = 0; k < order.length; k++) {
    const s = scored[order[k]!]!;
    const dropAt = c.firstDropDelaySec + (s.eventSec - first) * factor;
    drops[k] = {
      index: k,
      lane: crossLane(s.cross, balance),
      value: s.value,
      dropAt,
      landAt: dropAt + c.fallSec,
      radius: s.radius,
      ballId: s.ballId,
    };
  }
  return { drops, endsAt: drops[drops.length - 1]!.landAt + c.endPauseSec };
}

export function comboMult(count: number, balance: Balance): number {
  if (!(count >= 1)) return 0;
  let mult = 0;
  for (const step of balance.catch.combo) {
    if (step.from > count) break;
    mult = step.mult;
  }
  return mult;
}

export function isCaught(lane: number, basket: number, halfWidth: number): boolean {
  'worklet';
  return Math.abs(lane - basket) <= halfWidth;
}

export function createCatch(): CatchState {
  return { judged: 0, combo: 0, bestCombo: 0, caught: 0, dropped: 0, bonus: 0 };
}

export function judgeDrop(c: CatchState, drop: Drop, caught: boolean, balance: Balance): { state: CatchState; bonus: number } {
  if (drop.index !== c.judged) return { state: c, bonus: 0 };
  if (!caught) return { state: { ...c, judged: c.judged + 1, combo: 0, dropped: c.dropped + 1 }, bonus: 0 };
  const combo = c.combo + 1;
  const bonus = drop.value * comboMult(combo, balance);
  return {
    state: {
      judged: c.judged + 1,
      combo,
      bestCombo: Math.max(c.bestCombo, combo),
      caught: c.caught + 1,
      dropped: c.dropped,
      bonus: c.bonus + bonus,
    },
    bonus,
  };
}

export function dropRest(c: CatchState, plan: CatchPlan): CatchState {
  const rest = plan.drops.length - c.judged;
  if (rest <= 0) return c;
  return { ...c, judged: plan.drops.length, combo: 0, dropped: c.dropped + rest };
}
