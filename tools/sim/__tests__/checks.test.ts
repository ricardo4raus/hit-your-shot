import {
  createCatch,
  createRound,
  judgeDrop,
  planCatch,
  settleRound,
  type CatchPlan,
  type CatchState,
  type GameState,
  type RoundState,
  type ScoredBall,
} from '../../../src/engine';
import { balance, makeState, makeStateWith, rng } from '../../../src/engine/testing';
import { checkCatch, checkRound, checkSave, checkSpend } from '../checks';

function playedRound(state: GameState, money: number, shots: number, hits: number): RoundState {
  return { ...createRound(state, balance, 0, rng()), money, shots, hits };
}

function withMoney(state: GameState, money: number): GameState {
  const id = state.currentSport;
  return { ...state, sports: { ...state.sports, [id]: { ...state.sports[id], money } } };
}

describe('checkSave', () => {
  it('passes a fresh game', () => {
    expect(checkSave(makeState(), balance)).toEqual([]);
  });

  it('catches a state that does not load back', () => {
    const broken = ['the save does not load back (deserialize returned null)'];
    expect(checkSave(makeStateWith('basketball', { money: -5 }), balance)).toEqual(broken);
    expect(checkSave(makeStateWith('basketball', { money: Number.NaN }), balance)).toEqual(broken);
    // One limb with one assigned ball, so only the unknown ball id is wrong.
    expect(checkSave(makeStateWith('basketball', { limbs: 1, limbBalls: ['no-such-ball'] }), balance)).toEqual(broken);
  });

  it('catches a field the save drops', () => {
    const extra = { ...makeState(), stray: 1 } as unknown as GameState;
    expect(checkSave(extra, balance)).toEqual(['the save loads back different from the state']);
  });
});

describe('checkRound', () => {
  const before = makeState();
  const sport = before.currentSport;

  it('passes a round the engine settled', () => {
    const round = playedRound(before, 12, 5, 3);
    const settled = settleRound(before, balance, round);
    expect(settled.ok).toBe(true);
    expect(checkRound(before, settled.ok ? settled.state : null, round, sport, balance)).toEqual([]);
  });

  it('catches a refused settle', () => {
    const finished = { ...playedRound(before, 5, 2, 1), finished: true };
    const settled = settleRound(before, balance, finished);
    expect(settled.ok).toBe(false);
    expect(checkRound(before, settled.ok ? settled.state : null, finished, sport, balance)).toEqual(['settleRound refused the round']);
  });

  it('catches money that does not add up and more hits than shots', () => {
    const round = playedRound(before, 12, 2, 3);
    const settled = settleRound(before, balance, round);
    const wrong = settled.ok ? withMoney(settled.state, settled.state.sports[sport].money + 1) : null;
    const problems = checkRound(before, wrong, round, sport, balance);
    expect(problems.some((p) => p.includes('hits from'))).toBe(true);
    expect(problems.some((p) => p.includes('settled as'))).toBe(true);
  });
});

describe('checkRound with a catch bonus', () => {
  const before = makeState();
  const sport = before.currentSport;

  it('passes hits and bonus settled together and catches a bonus that did not arrive', () => {
    const round = playedRound(before, 12, 5, 3);
    const settled = settleRound(before, balance, round, { bonus: 7.5, bestCombo: 2, complete: true });
    const after = settled.ok ? settled.state : null;
    expect(checkRound(before, after, round, sport, balance, 7.5)).toEqual([]);
    expect(checkRound(before, after, round, sport, balance).some((p) => p.includes('settled as'))).toBe(true);
  });
});

describe('checkCatch', () => {
  const scored: ScoredBall[] = [0.5, 0.9, 1.4, 2.0, 2.2].map((eventSec, i) => ({
    eventSec,
    cross: (i - 2) * 0.05,
    value: i + 1,
    radius: 0.1,
    ballId: 'foam',
  }));
  const plan = planCatch(scored, balance);
  const caught = [true, true, false, true, true];
  function judged(p: CatchPlan, c: boolean[]): CatchState {
    let s = createCatch();
    for (const d of p.drops) s = judgeDrop(s, d, c[d.index] === true, balance).state;
    return s;
  }

  it('passes a catch judged by the engine', () => {
    expect(checkCatch(plan, caught, judged(plan, caught), 5, balance)).toEqual([]);
    expect(checkCatch(planCatch([], balance), [], createCatch(), 0, balance)).toEqual([]);
  });

  it('catches a bonus the combo rules do not pay and a tally that does not add up', () => {
    const state = judged(plan, caught);
    expect(checkCatch(plan, caught, { ...state, bonus: state.bonus + 1 }, 5, balance).some((p) => p.includes('combo rules pay'))).toBe(true);
    expect(checkCatch(plan, caught, { ...state, bonus: -1 }, 5, balance).some((p) => p.includes('catch bonus is -1'))).toBe(true);
    expect(checkCatch(plan, caught, { ...state, bestCombo: 9 }, 5, balance).some((p) => p.startsWith('best combo'))).toBe(true);
    expect(checkCatch(plan, caught, { ...state, judged: 4 }, 5, balance)).toContain('4 of 5 drops judged');
  });

  it('catches a plan that does not match the hits, a lane off the fall width and a span over maxSeconds', () => {
    const state = judged(plan, caught);
    expect(checkCatch(plan, caught, state, 6, balance)).toContain('5 drops for 6 hits');
    const offLane = { ...plan, drops: plan.drops.map((d, i) => (i === 2 ? { ...d, lane: 1.5 } : d)) };
    expect(checkCatch(offLane, caught, state, 5, balance)).toContain('drop 2 has lane 1.5');
    const last = plan.drops[4]!;
    const long = { ...plan, drops: [...plan.drops.slice(0, 4), { ...last, dropAt: plan.drops[0]!.dropAt + balance.catch.maxSeconds + 0.01 }] };
    expect(checkCatch(long, caught, state, 5, balance).some((p) => p.includes('more than maxSeconds'))).toBe(true);
  });
});

describe('checkSpend', () => {
  const before = makeStateWith('basketball', { money: 100 });

  it('passes money that went down', () => {
    expect(checkSpend(before, withMoney(before, 40), 'basketball', balance)).toEqual([]);
  });

  it('catches money that went up', () => {
    expect(checkSpend(before, withMoney(before, 140), 'basketball', balance)).toEqual(['spending raised money from 100 to 140']);
  });
});
