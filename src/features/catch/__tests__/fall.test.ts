import { defaultBalance, planCatch, type CatchPlan, type ScoredBall } from '@/engine';

import { catchLayout, comboStep, D_DROP, D_LAND, D_LANE, D_RADIUS, DROP_STRIDE, fallAt, fallY, laneFromX, laneX, packDrops } from '../fall';
import { judgeDue, makeRun, MAX_WORDS, WORD_STRIDE } from '../run';

const balance = defaultBalance;
const steps = balance.catch.combo.map((s) => s.from);

function ball(eventSec: number, cross: number, value = 10): ScoredBall {
  return { eventSec, cross, value, radius: 0.1, ballId: 'standard' };
}

describe('packDrops', () => {
  it('packs every drop in index order, four numbers each', () => {
    const plan = planCatch([ball(2, 0.1), ball(1, -0.3), ball(1.5, 0)], balance);
    const packed = packDrops(plan);
    expect(packed).toHaveLength(3 * DROP_STRIDE);
    for (const d of plan.drops) {
      const o = d.index * DROP_STRIDE;
      expect(packed[o + D_LANE]).toBeCloseTo(d.lane);
      expect(packed[o + D_DROP]).toBeCloseTo(d.dropAt);
      expect(packed[o + D_LAND]).toBeCloseTo(d.landAt);
      expect(packed[o + D_RADIUS]).toBeCloseTo(d.radius);
    }
    // Index order is drop order: landAt never goes down.
    for (let i = 1; i < 3; i++) expect(packed[i * DROP_STRIDE + D_LAND]!).toBeGreaterThanOrEqual(packed[(i - 1) * DROP_STRIDE + D_LAND]!);
  });

  it('sorts drops given out of order and cleans bad numbers', () => {
    const plan: CatchPlan = {
      drops: [
        {
          index: 1,
          lane: Number.NaN,
          dropAt: 2,
          landAt: 3,
          radius: -1,
          ballId: 'standard',
          value: 1,
        },
        {
          index: 0,
          lane: 4,
          dropAt: 1,
          landAt: 2,
          radius: 0.1,
          ballId: 'standard',
          value: 1,
        },
      ],
      endsAt: 3.5,
    };
    const packed = packDrops(plan);
    expect(packed[D_LANE]).toBe(1);
    expect(packed[D_DROP]).toBe(1);
    expect(packed[DROP_STRIDE + D_LANE]).toBe(0);
    expect(packed[DROP_STRIDE + D_RADIUS]).toBe(0);
  });

  it('packs an empty plan into an empty array', () => {
    expect(packDrops({ drops: [], endsAt: 1 })).toEqual([]);
  });
});

describe('the fall', () => {
  it('starts at the portal, reaches the rim at u = 1 and keeps speeding up past it', () => {
    expect(fallAt(0)).toBe(0);
    expect(fallAt(-1)).toBe(0);
    expect(fallAt(1)).toBeCloseTo(1);
    expect(fallY(0, 100, 600)).toBe(100);
    expect(fallY(1, 100, 600)).toBeCloseTo(600);
    let prevStep = 0;
    for (let u = 0.1; u <= 1.5; u += 0.1) {
      const step = fallAt(u) - fallAt(u - 0.1);
      expect(step).toBeGreaterThan(prevStep);
      prevStep = step;
    }
  });

  it('leaves the portal already moving', () => {
    expect(fallAt(0.05)).toBeGreaterThan(0.05 * 0.05);
  });
});

describe('lanes', () => {
  it('maps lanes to x and back, clamped', () => {
    expect(laneX(0, 200, 150)).toBe(200);
    expect(laneX(-1, 200, 150)).toBe(50);
    expect(laneX(1, 200, 150)).toBe(350);
    expect(laneFromX(275, 200, 150)).toBeCloseTo(0.5);
    expect(laneFromX(-500, 200, 150)).toBe(-1);
    expect(laneFromX(9999, 200, 150)).toBe(1);
    expect(laneFromX(Number.NaN, 200, 150)).toBe(0);
    expect(laneFromX(100, 200, 0)).toBe(0);
  });

  it('keeps lanes ±1 inside the screen and the portal under the top bar', () => {
    const l = catchLayout(375, 812, 47, 34, 0.2, 0.1);
    expect(laneX(-1, l.cx, l.fallHalf)).toBeGreaterThan(20);
    expect(laneX(1, l.cx, l.fallHalf)).toBeLessThan(355);
    expect(l.portalY).toBeGreaterThan(47 + 56);
    expect(l.rimY).toBeGreaterThan(l.portalY + 300);
    expect(l.floorY).toBeLessThan(812 - 34);
    expect(l.basketHalf).toBeCloseTo(0.2 * l.fallHalf);
    expect(0.1 * l.ballScale).toBeCloseTo(13);
  });
});

describe('comboStep', () => {
  it('finds the step of a combo count', () => {
    expect(comboStep(0, [1, 5, 10])).toBe(-1);
    expect(comboStep(1, [1, 5, 10])).toBe(0);
    expect(comboStep(4, [1, 5, 10])).toBe(0);
    expect(comboStep(5, [1, 5, 10])).toBe(1);
    expect(comboStep(99, [1, 5, 10])).toBe(2);
  });
});

describe('judgeDue', () => {
  const half = balance.catch.basketHalfWidth;

  it('judges nothing before the first landing and returns null', () => {
    const run = makeRun(planCatch([ball(1, 0)], balance));
    expect(judgeDue(run, 0.5, 0, half, steps)).toBeNull();
    expect(run.next).toBe(0);
  });

  it('judges due drops in order with isCaught, once each', () => {
    // Lanes: 0, +1, 0 (cross / crossingHalfWidthM).
    const cw = balance.catch.crossingHalfWidthM;
    const plan = planCatch([ball(1, 0), ball(1.2, cw), ball(1.4, 0)], balance);
    const run = makeRun(plan);
    const pairs = judgeDue(run, plan.drops[1]!.landAt, 0, half, steps);
    expect(pairs).toEqual([0, 1, 1, 0]);
    expect(run.combo).toBe(0);
    expect(run.lastDropAt).toBeCloseTo(plan.drops[1]!.landAt);
    // The same time again judges nothing new.
    expect(judgeDue(run, plan.drops[1]!.landAt, 0, half, steps)).toBeNull();
    expect(judgeDue(run, 99, 0, half, steps)).toEqual([2, 1]);
    expect(run.combo).toBe(1);
    expect(run.res).toEqual([1, 0, 1]);
    expect(run.next).toBe(3);
  });

  it('judges several drops landing in the same frame in one call', () => {
    const plan = planCatch([ball(1, 0), ball(1, 0), ball(1, 0)], balance);
    const run = makeRun(plan);
    expect(judgeDue(run, plan.drops[0]!.landAt, 0, half, steps)).toEqual([0, 1, 1, 1, 2, 1]);
    expect(run.combo).toBe(3);
  });

  it('pops a word when the combo reaches a step above the first, at most MAX_WORDS kept', () => {
    const balls = Array.from({ length: 25 }, (_, i) => ball(1 + i * 0.01, 0));
    const run = makeRun(planCatch(balls, balance));
    judgeDue(run, 99, 0.05, half, steps);
    expect(run.combo).toBe(25);
    const kinds: number[] = [];
    for (let i = 0; i < MAX_WORDS; i++) kinds.push(run.words[i * WORD_STRIDE]!);
    // Steps from 5, 10 and 20: three words, the ring keeps the last two.
    expect(kinds.sort()).toEqual([2, 3]);
    expect(run.words[2]).toBeCloseTo(0.05);
  });
});
