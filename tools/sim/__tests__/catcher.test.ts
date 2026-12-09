import {
  createInitialState,
  createRound,
  parseBalance,
  planCatch,
  portalOpensAt,
  type Balance,
  type CatchPlan,
  type Drop,
  type RoundState,
} from '../../../src/engine';
import { balance, fixedRng, rng } from '../../../src/engine/testing';
import { AVERAGE_CATCHER, catcherFor, none, still, tracker } from '../catcher';
import { playRound, roundWallSec, simulateCampaign } from '../core';

/** The default balance with the catch on, a still hoop (the portal round) and a basket 0.2 lanes to each side. */
function withCatch(): Balance {
  const raw = JSON.parse(JSON.stringify(balance)) as Balance;
  raw.catch.enabled = true;
  raw.catch.basketHalfWidth = 0.2;
  raw.sports.basketball.target.motion.amplitude = 0;
  return parseBalance(raw);
}

function drop(index: number, lane: number, landAt: number, value = 1): Drop {
  return { index, lane, value, dropAt: landAt - 1, landAt, radius: 0.1, ballId: 'foam' };
}

function planOf(drops: Drop[]): CatchPlan {
  return { drops, endsAt: (drops[drops.length - 1]?.landAt ?? 0) + 0.5 };
}

const b = withCatch();

describe('catch models', () => {
  const plan = planOf([drop(0, 0.1, 1), drop(1, -0.5, 1.2), drop(2, 0.9, 2)]);

  it('none catches nothing', () => {
    expect(none(plan, b)).toEqual([false, false, false]);
    expect(none(planOf([]), b)).toEqual([]);
  });

  it('still catches only what falls into the basket in the middle', () => {
    expect(still(plan, b)).toEqual([true, false, false]);
    expect(still(planOf([drop(0, 0.2, 1), drop(1, -0.2, 1), drop(2, 0.2 + 1e-9, 1)]), b)).toEqual([true, true, false]);
  });

  it('tracker moves at most its speed toward the next drop and judges at the landing', () => {
    const catcher = tracker(2.5, 0, rng());
    const caught = catcher(
      planOf([
        // 1 s to cover 1 lane at 2.5 lanes/s: reached, caught; the basket stops at 1.
        drop(0, 1, 1),
        // 0.1 s: only 0.25 lanes toward -1, the basket ends at 0.75: dropped.
        drop(1, -1, 1.1),
        // Lands at the same moment: judged where the basket is (0.75), within 0.2: caught.
        drop(2, 0.8, 1.1),
        // 0.4 s covers 1 lane: from 0.75 the basket gets to -0.25, and the ball at -0.3 is inside.
        drop(3, -0.3, 1.5),
      ]),
      b,
    );
    expect(caught).toEqual([true, false, true, true]);
  });

  it('tracker misses catchable balls with probability slip, rolling only for those', () => {
    const p = planOf([drop(0, 0, 1), drop(1, -1, 1), drop(2, 0, 2), drop(3, 0, 3)]);
    // Rolls: 0.4 (< 0.5, slips) for drop 0, none for the out-of-reach drop 1, 0.6 (kept) for drop 2, 0.1 (slips) for drop 3.
    expect(tracker(10, 0.5, fixedRng(0.4, 0.6, 0.1))(p, b)).toEqual([false, false, true, false]);
    expect(tracker(10, 1, rng())(p, b)).toEqual([false, false, false, false]);
  });

  it('is deterministic for a seed', () => {
    const big = planCatch(
      Array.from({ length: 60 }, (_, i) => ({ eventSec: i * 0.05, cross: ((i * 37) % 41) / 100 - 0.2, value: 1, radius: 0.1, ballId: 'foam' })),
      b,
    );
    const a = catcherFor('average', rng(5))(big, b);
    expect(catcherFor('average', rng(5))(big, b)).toEqual(a);
    expect(a.length).toBe(60);
    expect(catcherFor('none', rng())(big, b).some(Boolean)).toBe(false);
    expect(AVERAGE_CATCHER.slip).toBeGreaterThan(0);
  });
});

describe('roundWallSec', () => {
  it('is the shoot alone without a catch', () => {
    const off = { ...balance, catch: { ...balance.catch, enabled: false } };
    const state = createInitialState(off, 0, 1);
    const r = playRound(state, off, rng(), 4);
    expect(r.seconds).toBe(off.shootSeconds);
    expect(r.catchState).toBeNull();
  });

  it('adds the portal wait, the catch and the swoosh back in the portal round', () => {
    const plan = planOf([drop(0, 0, 2.2), drop(1, 0, 3)]);
    const late: RoundState = {
      ...createRound(createInitialState(b, 0, 1), b, 0, rng()),
      shots: 3,
      hits: 2,
      money: 2,
      lastHitSec: b.shootSeconds + 0.4,
    };
    expect(roundWallSec(b, late, plan)).toBeCloseTo(portalOpensAt(late, b) + plan.endsAt + b.catch.swooshSec, 12);
    expect(roundWallSec(b, late, plan)).toBeCloseTo(b.shootSeconds + 0.4 + b.catch.portalDelaySec + plan.endsAt + b.catch.swooshSec, 12);
    expect(roundWallSec(b, { ...late, hits: 0 }, null)).toBe(b.shootSeconds);
    const off = { ...b, catch: { ...b.catch, enabled: false } };
    expect(roundWallSec(off, late, plan)).toBe(off.shootSeconds);
  });
});

describe('playRound with the catch on', () => {
  it('pays the combo bonus on top of the hits and breaks no rule, for every catcher', () => {
    for (const kind of ['none', 'still', 'average'] as const) {
      let state = createInitialState(b, 0, 3);
      const r = rng(11);
      let bonus = 0;
      for (let i = 0; i < 15; i++) {
        const before = state.sports.basketball.money;
        const played = playRound(state, b, r, 4, kind);
        expect(played.problems).toEqual([]);
        expect(played.state.sports.basketball.money).toBeCloseTo(before + played.money + played.bonus, 9);
        if (played.hits > 0) {
          expect(played.catchState?.judged).toBe(played.hits);
          expect(played.seconds).toBeGreaterThan(b.shootSeconds);
        } else {
          expect(played.seconds).toBe(b.shootSeconds);
        }
        bonus += played.bonus;
        state = played.state;
      }
      if (kind === 'none') expect(bonus).toBe(0);
      else expect(bonus).toBeGreaterThan(0);
    }
  });

  it('a short campaign runs clean with every catcher', () => {
    for (const catcher of ['none', 'still', 'average'] as const) {
      const c = simulateCampaign(b, 2, { rounds: 25, estimateSamples: 8, catcher });
      expect(c.violations).toEqual([]);
      expect(c.rounds[c.rounds.length - 1]!.timeSec).toBeGreaterThan(25 * b.shootSeconds);
    }
  });
});
