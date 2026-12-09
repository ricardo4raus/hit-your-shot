import { parseBalance, type Balance } from '../balance';
import { comboMult, createCatch, crossLane, dropRest, isCaught, judgeDrop, planCatch, portalOpensAt } from '../catch';
import { createRng } from '../rng';
import { createRound } from '../round';
import { balance, makeState, rng, T0 } from '../testing';
import type { CatchPlan, CatchState, RoundState, ScoredBall } from '../types';

const c = balance.catch;

function ball(eventSec: number, overrides: Partial<ScoredBall> = {}): ScoredBall {
  return { eventSec, cross: 0, value: 1, radius: 0.1, ballId: 'foam', ...overrides };
}

function roundWith(overrides: Partial<RoundState>): RoundState {
  return { ...createRound(makeState(), balance, T0, rng()), ...overrides };
}

/** The default balance with other combo steps, so the multipliers in a test read plainly. */
function withCombo(combo: { from: number; mult: number }[]): Balance {
  const raw = JSON.parse(JSON.stringify(balance)) as Balance;
  raw.catch.combo = combo;
  return parseBalance(raw);
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/** Judges every drop of the plan in order and returns the final state and each drop's bonus. */
function judgeAll(plan: CatchPlan, caught: boolean[], b: Balance): { state: CatchState; bonuses: number[] } {
  let state = createCatch();
  const bonuses: number[] = [];
  for (const drop of plan.drops) {
    const r = judgeDrop(state, drop, caught[drop.index] === true, b);
    state = r.state;
    bonuses.push(r.bonus);
  }
  return { state, bonuses };
}

describe('crossLane', () => {
  it('divides the crossing offset by crossingHalfWidthM, keeping the sign', () => {
    const w = c.crossingHalfWidthM;
    expect(crossLane(0, balance)).toBe(0);
    expect(crossLane(w / 2, balance)).toBeCloseTo(0.5, 12);
    expect(crossLane(-w / 4, balance)).toBeCloseTo(-0.25, 12);
    expect(crossLane(w, balance)).toBe(1);
    expect(crossLane(-w, balance)).toBe(-1);
  });

  it('clamps offsets beyond the half width to the edges', () => {
    expect(crossLane(c.crossingHalfWidthM * 1.01, balance)).toBe(1);
    expect(crossLane(-c.crossingHalfWidthM * 3, balance)).toBe(-1);
    expect(crossLane(1e9, balance)).toBe(1);
  });

  it('puts a non-finite offset in the middle', () => {
    expect(crossLane(Number.NaN, balance)).toBe(0);
    expect(crossLane(Number.POSITIVE_INFINITY, balance)).toBe(0);
    expect(crossLane(Number.NEGATIVE_INFINITY, balance)).toBe(0);
  });
});

describe('portalOpensAt', () => {
  it('opens portalDelaySec after the end of the shoot when the last hit came before it', () => {
    const round = roundWith({ lastHitSec: balance.shootSeconds - 0.5 });
    expect(portalOpensAt(round, balance)).toBeCloseTo(balance.shootSeconds + c.portalDelaySec, 12);
  });

  it('waits for a hit that goes in after the end of the shoot', () => {
    const late = balance.shootSeconds + 1.2;
    expect(portalOpensAt(roundWith({ lastHitSec: late }), balance)).toBeCloseTo(late + c.portalDelaySec, 12);
  });

  it('uses the round\'s own length and works with no hit at all', () => {
    expect(portalOpensAt(roundWith({ seconds: 7, lastHitSec: 0 }), balance)).toBeCloseTo(7 + c.portalDelaySec, 12);
  });
});

describe('planCatch', () => {
  it('orders the drops by eventSec and keeps the input order for ties', () => {
    const plan = planCatch([ball(2, { ballId: 'a' }), ball(1, { ballId: 'b' }), ball(2, { ballId: 'c' }), ball(1, { ballId: 'd' })], balance);
    expect(plan.drops.map((d) => d.ballId)).toEqual(['b', 'd', 'a', 'c']);
    expect(plan.drops.map((d) => d.index)).toEqual([0, 1, 2, 3]);
    // Tied balls leave the portal together.
    expect(plan.drops[0]!.dropAt).toBe(plan.drops[1]!.dropAt);
    expect(plan.drops[2]!.dropAt).toBe(plan.drops[3]!.dropAt);
  });

  it('carries lane, value, radius and ball id of each ball', () => {
    const plan = planCatch([ball(1.5, { cross: c.crossingHalfWidthM / 2, value: 7, radius: 0.12, ballId: 'regulation' })], balance);
    expect(plan.drops).toEqual([
      { index: 0, lane: 0.5, value: 7, dropAt: c.firstDropDelaySec, landAt: c.firstDropDelaySec + c.fallSec, radius: 0.12, ballId: 'regulation' },
    ]);
  });

  it('starts the first drop at firstDropDelaySec and keeps the gaps when the span fits', () => {
    const plan = planCatch([ball(1.0), ball(1.5), ball(3.0)], balance);
    expect(plan.drops[0]!.dropAt).toBe(c.firstDropDelaySec);
    expect(plan.drops[1]!.dropAt - plan.drops[0]!.dropAt).toBeCloseTo(0.5, 12);
    expect(plan.drops[2]!.dropAt - plan.drops[0]!.dropAt).toBeCloseTo(2.0, 12);
  });

  it('keeps a span of exactly maxSeconds as it is', () => {
    const plan = planCatch([ball(0.5), ball(0.5 + c.maxSeconds)], balance);
    expect(plan.drops[1]!.dropAt - plan.drops[0]!.dropAt).toBeCloseTo(c.maxSeconds, 12);
  });

  it('shrinks every gap by one factor so a long span lasts exactly maxSeconds', () => {
    const span = c.maxSeconds * 2;
    const plan = planCatch([ball(1), ball(1 + span / 4), ball(1 + span)], balance);
    const first = plan.drops[0]!.dropAt;
    expect(first).toBe(c.firstDropDelaySec);
    expect(plan.drops[1]!.dropAt - first).toBeCloseTo(c.maxSeconds / 4, 12);
    expect(plan.drops[2]!.dropAt - first).toBeCloseTo(c.maxSeconds, 12);
  });

  it('lands every ball fallSec after it drops and ends endPauseSec after the last landing', () => {
    const plan = planCatch([ball(0.4), ball(2.2), ball(1.1)], balance);
    for (const d of plan.drops) expect(d.landAt).toBe(d.dropAt + c.fallSec);
    expect(plan.endsAt).toBe(plan.drops[plan.drops.length - 1]!.landAt + c.endPauseSec);
  });

  it('plans nothing for no balls and ends at firstDropDelaySec', () => {
    expect(planCatch([], balance)).toEqual({ drops: [], endsAt: c.firstDropDelaySec });
  });

  it('does not mutate its input', () => {
    const input = [ball(3, { ballId: 'x' }), ball(1, { ballId: 'y' }), ball(2, { ballId: 'z' })];
    const copy = JSON.parse(JSON.stringify(input)) as ScoredBall[];
    deepFreeze(input);
    planCatch(input, balance);
    expect(input).toEqual(copy);
  });
});

describe('comboMult', () => {
  it('is the multiplier of the last step reached, step by step', () => {
    const b = withCombo([
      { from: 1, mult: 1 },
      { from: 3, mult: 2 },
      { from: 6, mult: 4 },
    ]);
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => comboMult(n, b))).toEqual([1, 1, 2, 2, 2, 4, 4]);
  });

  it('follows the steps in balance.json and stops at the last one (the cap)', () => {
    const steps = c.combo;
    steps.forEach((step, i) => {
      expect(comboMult(step.from, balance)).toBe(step.mult);
      if (i > 0) expect(comboMult(step.from - 1, balance)).toBe(steps[i - 1]!.mult);
    });
    const last = steps[steps.length - 1]!;
    expect(comboMult(last.from + 1, balance)).toBe(last.mult);
    expect(comboMult(last.from * 1000, balance)).toBe(last.mult);
  });

  it('is 0 for no combo', () => {
    expect(comboMult(0, balance)).toBe(0);
    expect(comboMult(-3, balance)).toBe(0);
    expect(comboMult(Number.NaN, balance)).toBe(0);
  });
});

describe('isCaught', () => {
  it('catches a ball inside the opening, edges included, on both sides', () => {
    expect(isCaught(0, 0, 0.25)).toBe(true);
    expect(isCaught(0.75, 0.5, 0.25)).toBe(true);
    expect(isCaught(0.25, 0.5, 0.25)).toBe(true);
    expect(isCaught(-0.25, 0, 0.25)).toBe(true);
  });

  it('drops a ball just outside the opening', () => {
    expect(isCaught(0.75 + 1e-9, 0.5, 0.25)).toBe(false);
    expect(isCaught(-0.25 - 1e-9, 0, 0.25)).toBe(false);
    expect(isCaught(1, -1, c.basketHalfWidth)).toBe(false);
  });
});

describe('judgeDrop', () => {
  const b = withCombo([
    { from: 1, mult: 1 },
    { from: 3, mult: 2 },
  ]);
  const plan = planCatch([10, 20, 30, 40, 50].map((value, i) => ball(i * 0.3, { value })), b);

  it('builds the combo, pays value × the multiplier of the new count, and a drop ends the combo', () => {
    const { state, bonuses } = judgeAll(plan, [true, true, true, false, true], b);
    expect(bonuses).toEqual([10, 20, 60, 0, 50]);
    expect(state).toEqual({ judged: 5, combo: 1, bestCombo: 3, caught: 4, dropped: 1, bonus: 140 });
  });

  it('starts a new combo at 1 after a drop and keeps the best combo', () => {
    const { state, bonuses } = judgeAll(plan, [true, false, true, true, true], b);
    // Second combo: counts 1, 2, 3 → ×1, ×1, ×2.
    expect(bonuses).toEqual([10, 0, 30, 40, 100]);
    expect(state.bestCombo).toBe(3);
    expect(state.combo).toBe(3);
  });

  it('enforces the order: a drop out of turn changes nothing and pays nothing', () => {
    const start = deepFreeze(createCatch());
    const skipped = judgeDrop(start, plan.drops[1]!, true, b);
    expect(skipped.state).toBe(start);
    expect(skipped.bonus).toBe(0);
    const first = judgeDrop(start, plan.drops[0]!, true, b).state;
    // The same drop twice is out of turn too.
    const again = judgeDrop(first, plan.drops[0]!, true, b);
    expect(again.state).toBe(first);
    expect(again.bonus).toBe(0);
  });

  it('never mutates the state it is given', () => {
    const start = deepFreeze(createCatch());
    const caught = judgeDrop(start, plan.drops[0]!, true, b).state;
    deepFreeze(caught);
    judgeDrop(caught, plan.drops[1]!, false, b);
    expect(start).toEqual(createCatch());
    expect(caught).toEqual({ judged: 1, combo: 1, bestCombo: 1, caught: 1, dropped: 0, bonus: 10 });
  });
});

describe('dropRest', () => {
  const plan = planCatch([1, 2, 3, 4, 5].map((value, i) => ball(i, { value })), balance);

  it('counts every drop not judged yet as dropped and ends the combo', () => {
    const { state } = judgeAll({ ...plan, drops: plan.drops.slice(0, 2) }, [true, true], balance);
    const rest = dropRest(state, plan);
    expect(rest).toEqual({ ...state, judged: 5, combo: 0, dropped: 3 });
    expect(rest.bonus).toBe(state.bonus);
    expect(rest.bestCombo).toBe(2);
  });

  it('changes nothing when every drop is judged', () => {
    const { state } = judgeAll(plan, [true, false, true, true, false], balance);
    expect(dropRest(state, plan)).toBe(state);
    const empty = createCatch();
    expect(dropRest(empty, planCatch([], balance))).toBe(empty);
  });
});

describe('catch properties over seeded random rounds', () => {
  it('keeps lanes in range, drops in order, the span within maxSeconds and the bonuses summed', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const r = createRng(seed);
      const n = Math.floor(r() * 80);
      const scored: ScoredBall[] = [];
      for (let i = 0; i < n; i++) {
        // Some times rounded to tenths so ties happen; offsets up to three half widths so the clamp is exercised.
        const t = r() * 12;
        scored.push(
          ball(r() < 0.3 ? Math.round(t * 10) / 10 : t, {
            cross: (r() * 2 - 1) * 3 * c.crossingHalfWidthM,
            value: r() * 100,
            ballId: String(i),
          }),
        );
      }
      const plan = planCatch(scored, balance);
      expect(plan.drops.length).toBe(n);

      let prev = -Infinity;
      let prevEvent = -Infinity;
      let prevId = -1;
      plan.drops.forEach((d, k) => {
        expect(d.index).toBe(k);
        expect(d.lane).toBeGreaterThanOrEqual(-1);
        expect(d.lane).toBeLessThanOrEqual(1);
        expect(d.dropAt).toBeGreaterThanOrEqual(prev);
        expect(d.landAt).toBe(d.dropAt + c.fallSec);
        // The order is the scoring order, ties in input order.
        const id = Number(d.ballId);
        const event = scored[id]!.eventSec;
        expect(event > prevEvent || (event === prevEvent && id > prevId)).toBe(true);
        prev = d.dropAt;
        prevEvent = event;
        prevId = id;
      });
      if (n > 0) {
        expect(plan.drops[0]!.dropAt).toBe(c.firstDropDelaySec);
        expect(plan.drops[n - 1]!.dropAt - plan.drops[0]!.dropAt).toBeLessThanOrEqual(c.maxSeconds + 1e-9);
      }

      const caught = plan.drops.map(() => r() < 0.6);
      const { state, bonuses } = judgeAll(plan, caught, balance);
      expect(bonuses.reduce((sum, x) => sum + x, 0)).toBe(state.bonus);
      expect(state.bonus).toBeGreaterThanOrEqual(0);
      expect(state.judged).toBe(n);
      expect(state.caught + state.dropped).toBe(n);
      expect(state.caught).toBe(caught.filter(Boolean).length);
      expect(state.bestCombo).toBeLessThanOrEqual(state.caught);
    }
  });
});

describe('performance', () => {
  it('plans a catch of 5000 balls in under 50 ms', () => {
    const r = createRng(7);
    const scored = Array.from({ length: 5000 }, (_, i) => ball(r() * 30, { cross: r() - 0.5, value: r() * 10, ballId: String(i) }));
    planCatch(scored, balance);
    const started = performance.now();
    const plan = planCatch(scored, balance);
    const ms = performance.now() - started;
    expect(plan.drops.length).toBe(5000);
    expect(ms).toBeLessThan(50);
  });
});
