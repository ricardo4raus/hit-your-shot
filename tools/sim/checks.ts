/**
 * State checks for the simulator (tools/sim/core.ts). The bot runs them after every round and after every spend, so a long campaign
 * tests the engine's rules the way thousands of real rounds would: a broken number, a refused settle or a save that does not load
 * back shows up as a violation with the round where it first happened.
 *
 * The save round trip is the main check: deserialize() already validates every field and every reference against the balance
 * (finite non-negative money, levels within [0, maxLevel], owned and assigned balls that exist, limbBalls.length === limbs).
 *
 * No file system access here, so Jest can import it.
 */
import { deserialize, serialize, type Balance, type GameState, type RoundState, type SportId } from '../../src/engine';

export interface Violation {
  /** Round index (0-based) in the campaign. */
  round: number;
  stage: 'round' | 'spend';
  problem: string;
}

/** Keep only the first violations of a campaign; one broken rule usually repeats every round after. */
export const MAX_VIOLATIONS = 20;

/** Structural equality. Keys holding undefined are ignored: JSON drops them, so a save never has them. */
function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const defined = (o: object) => Object.keys(o).filter((k) => (o as Record<string, unknown>)[k] !== undefined);
  const ka = defined(a);
  const kb = defined(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/** The state is valid and survives a save and a load unchanged. */
export function checkSave(state: GameState, balance: Balance): string[] {
  const loaded = deserialize(serialize(state, 0), balance);
  if (!loaded) return ['the save does not load back (deserialize returned null)'];
  if (!deepEqual(loaded, state)) return ['the save loads back different from the state'];
  return [];
}

/** One settled round: the round's numbers are sane and the money arrived. `after` is null when settleRound refused. */
export function checkRound(before: GameState, after: GameState | null, round: RoundState, sportId: SportId, balance: Balance): string[] {
  if (!after) return ['settleRound refused the round'];
  const out: string[] = [];
  if (!Number.isFinite(round.money) || round.money < 0) out.push(`round money is ${round.money}`);
  if (round.hits > round.shots) out.push(`${round.hits} hits from ${round.shots} shots`);
  const was = before.sports[sportId];
  const now = after.sports[sportId];
  if (now.money !== was.money + round.money) out.push(`money ${was.money} + round ${round.money} settled as ${now.money}`);
  if (now.roundsPlayed !== was.roundsPlayed + 1) out.push(`roundsPlayed went from ${was.roundsPlayed} to ${now.roundsPlayed}`);
  out.push(...checkSave(after, balance));
  return out;
}

/** One spend: money only goes down and never below zero. */
export function checkSpend(before: GameState, after: GameState, sportId: SportId, balance: Balance): string[] {
  const out: string[] = [];
  const was = before.sports[sportId].money;
  const now = after.sports[sportId].money;
  if (now > was) out.push(`spending raised money from ${was} to ${now}`);
  if (now < 0) out.push(`money is ${now} after spending`);
  out.push(...checkSave(after, balance));
  return out;
}
