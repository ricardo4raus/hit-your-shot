/**
 * Catch models for the simulator (docs/decisions.md 2026-12-09, lead decisions for the portal round: an average catcher the balance is
 * tuned for, one that catches nothing and one that never moves the basket). A model looks at a planned catch (E.planCatch) and says
 * for each drop, by its index, whether it is caught. The game's rules stay in the engine: models judge with E.isCaught and
 * balance.catch.basketHalfWidth, and the bonus is paid by E.judgeDrop.
 *
 * Deterministic: randomness only through the rng a model is given. No file system access here, so Jest can import it.
 */
import { isCaught, type Balance, type CatchPlan, type Rng } from '../../src/engine';

/** Whether each drop of the plan is caught, by drop index. */
export type CatchModel = (plan: CatchPlan, balance: Balance) => boolean[];

export type CatcherKind = 'none' | 'still' | 'average';
export const CATCHER_KINDS: readonly CatcherKind[] = ['none', 'still', 'average'];

/**
 * The average player. 2.5 lanes per second crosses the whole fall width (2 lanes) in 0.8 s, well inside the 1.3 s fall, so a sparse
 * rain is always reachable and only a dense one outruns the basket; 1 catchable ball in 10 is still missed (a late or shaky finger).
 * First guesses, to be checked against the phone tests.
 */
export const AVERAGE_CATCHER = { speedLanesPerSec: 2.5, slip: 0.1 } as const;

/** Catches nothing: the player who ignores the catch. The game must still progress for them. */
export const none: CatchModel = (plan) => plan.drops.map(() => false);

/** Never moves the basket from the middle: shows how much of the combo bonus accuracy alone earns. */
export const still: CatchModel = (plan, balance) => plan.drops.map((d) => isCaught(d.lane, 0, balance.catch.basketHalfWidth));

/**
 * Follows the rain: the basket starts in the middle at catch time 0 and, between one judgment and the next, moves toward the lane of
 * the next drop not judged yet by at most speedLanesPerSec × the time between them. Each drop is judged at its landAt where the basket
 * then is (drops landing together are judged at the same spot). A catchable ball is missed with probability `slip` (one rng roll per
 * catchable ball; none for the others).
 */
export function tracker(speedLanesPerSec: number, slip: number, rng: Rng): CatchModel {
  return (plan, balance) => {
    const half = balance.catch.basketHalfWidth;
    const out = plan.drops.map(() => false);
    let basket = 0;
    let at = 0;
    for (const drop of plan.drops) {
      const dt = drop.landAt > at ? drop.landAt - at : 0;
      const reach = speedLanesPerSec * dt;
      const gap = drop.lane - basket;
      basket = Math.abs(gap) <= reach ? drop.lane : basket + Math.sign(gap) * reach;
      if (drop.landAt > at) at = drop.landAt;
      out[drop.index] = isCaught(drop.lane, basket, half) && !(slip > 0 && rng() < slip);
    }
    return out;
  };
}

/** The model for a bot option. `average` draws its slips from `rng`. */
export function catcherFor(kind: CatcherKind, rng: Rng): CatchModel {
  if (kind === 'none') return none;
  if (kind === 'still') return still;
  return tracker(AVERAGE_CATCHER.speedLanesPerSec, AVERAGE_CATCHER.slip, rng);
}

/** One line for reports: which catcher ran, with its numbers. */
export function describeCatcher(kind: CatcherKind): string {
  if (kind === 'none') return 'none (catches nothing)';
  if (kind === 'still') return 'still (basket stays in the middle)';
  return `average (follows the rain at ${AVERAGE_CATCHER.speedLanesPerSec} lanes/s, misses ${AVERAGE_CATCHER.slip * 100}% of catchable balls)`;
}
