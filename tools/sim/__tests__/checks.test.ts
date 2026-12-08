import { createRound, settleRound, type GameState, type RoundState } from '../../../src/engine';
import { balance, makeState, makeStateWith, rng } from '../../../src/engine/testing';
import { checkRound, checkSave, checkSpend } from '../checks';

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

describe('checkSpend', () => {
  const before = makeStateWith('basketball', { money: 100 });

  it('passes money that went down', () => {
    expect(checkSpend(before, withMoney(before, 40), 'basketball', balance)).toEqual([]);
  });

  it('catches money that went up', () => {
    expect(checkSpend(before, withMoney(before, 140), 'basketball', balance)).toEqual(['spending raised money from 100 to 140']);
  });
});
