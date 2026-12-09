/**
 * The catch's running state on the UI thread (docs/game-design.md "The catch basket", "Combos"). Made once on the JS thread when the catch
 * starts (makeRun: the plan packed into one flat array plus preallocated arrays) and moved to the UI thread in one shared value; from then
 * on only the frame loop touches it, in place.
 *
 * judgeDue judges every drop whose landAt has come, in index order, against the basket's lane with the engine's isCaught (the same rule
 * the store pays by), keeps the combo and the popup words, and returns the new judgments as flat [index, 1|0, ...] pairs for one
 * reportCatch call, or null when nothing new was judged (no bridge call that frame).
 */
import { isCaught, type CatchPlan } from '@/engine';

import { comboStep, D_LAND, D_LANE, DROP_STRIDE, packDrops } from './fall';

/** Popup words kept at once (design rules 9.1: at most two on screen). */
export const MAX_WORDS = 2;
/** Numbers per word record: combo step index (-1 none), catch time it appeared, basket lane then. */
export const WORD_STRIDE = 3;

export interface CatchRun {
  /** packDrops(plan): DROP_STRIDE numbers per drop, in index order. */
  drops: number[];
  n: number;
  /** Per drop: -1 not judged yet, 1 caught, 0 dropped. */
  res: number[];
  /** The next drop to judge. */
  next: number;
  /** The first drop still drawn (everything before it has finished its catch or drop). */
  live: number;
  /** Catches in a row. */
  combo: number;
  /** Catch time of the latest catch (the basket dips); -1 before the first. */
  lastCatchAt: number;
  /** Catch time of the latest drop (the count flashes); -1 before the first. */
  lastDropAt: number;
  /** MAX_WORDS records of WORD_STRIDE numbers, a ring; wordNext is where the next one goes. */
  words: number[];
  wordNext: number;
  /** Catch time the scene was last drawn at; a frame at the same time (paused) draws nothing new. */
  lastCt: number;
}

export function makeRun(plan: CatchPlan): CatchRun {
  const drops = packDrops(plan);
  const n = drops.length / DROP_STRIDE;
  const words: number[] = new Array(MAX_WORDS * WORD_STRIDE);
  for (let i = 0; i < MAX_WORDS; i++) {
    words[i * WORD_STRIDE] = -1;
    words[i * WORD_STRIDE + 1] = 0;
    words[i * WORD_STRIDE + 2] = 0;
  }
  return {
    drops,
    n,
    res: new Array<number>(n).fill(-1),
    next: 0,
    live: 0,
    combo: 0,
    lastCatchAt: -1,
    lastDropAt: -1,
    words,
    wordNext: 0,
    lastCt: -1,
  };
}

/**
 * Judges the drops that reached the basket by catch time `ct`. `steps` are catch.combo's `from` values; a combo reaching a step above the
 * first gets a popup word. Mutates `run`; returns the new [index, 1|0, ...] pairs or null.
 */
export function judgeDue(run: CatchRun, ct: number, basket: number, halfWidth: number, steps: readonly number[]): number[] | null {
  'worklet';
  let pairs: number[] | null = null;
  const d = run.drops;
  while (run.next < run.n) {
    const i = run.next;
    const o = i * DROP_STRIDE;
    if (d[o + D_LAND]! > ct) break;
    const caught = isCaught(d[o + D_LANE]!, basket, halfWidth);
    run.res[i] = caught ? 1 : 0;
    run.next = i + 1;
    if (caught) {
      const before = comboStep(run.combo, steps);
      run.combo += 1;
      run.lastCatchAt = d[o + D_LAND]!;
      const after = comboStep(run.combo, steps);
      if (after > before && after > 0) {
        const w = run.wordNext * WORD_STRIDE;
        run.words[w] = after;
        run.words[w + 1] = d[o + D_LAND]!;
        run.words[w + 2] = basket;
        run.wordNext = (run.wordNext + 1) % MAX_WORDS;
      }
    } else {
      run.combo = 0;
      run.lastDropAt = d[o + D_LAND]!;
    }
    if (pairs === null) pairs = [];
    pairs.push(i, caught ? 1 : 0);
  }
  return pairs;
}
