/**
 * The store's live round (portal round, 2026-12-09): the shoot, the portal, the catch, reportCatch, the grace period, and what leaving
 * or pausing the app does to each stage. Runs the real store on Jest's fake clock: Date.now and the 30 Hz round loop are both fake, so
 * every stage boundary can be stepped to. The services are an in-memory save and silent fakes, the UI feedback module is no-ops, and
 * AppState.addEventListener is spied on so the tests can send 'inactive', 'active' and 'background'.
 */
import { AppState, type AppStateStatus } from 'react-native';

import * as E from '@/engine';

const saved: { data: string | null } = { data: null };

jest.mock('@/services', () => ({
  services: {
    save: {
      load: () => saved.data,
      loadBackup: () => null,
      save: (d: string) => {
        saved.data = d;
      },
      clear: () => {
        saved.data = null;
      },
    },
    ads: { isTest: true, showRewarded: async () => ({ rewarded: true }) },
    purchases: { isTest: true, buy: async () => ({ ok: true }), restore: async () => [], priceText: () => null },
    audio: { play: () => {}, setEnabled: () => {} },
  },
}));

jest.mock('@/ui/feedback', () => ({
  cancelMoneyPulses: () => {},
  heavyHaptic: () => {},
  mediumHaptic: () => {},
  tickHaptic: () => {},
  pulseMoneyAt: () => {},
  setHapticsGetter: () => {},
}));

// Imported after the mocks.
import { balance, useGame } from '../game';

const TICK_MS = 1000 / 30;
/** The store's CATCH_GRACE_SEC. */
const GRACE_MS = 1500;
const START = Date.UTC(2026, 5, 1, 12);

let appListener: ((s: AppStateStatus) => void) | null = null;
const original = {
  enabled: balance.catch.enabled,
  amplitude: balance.sports.basketball.target.motion.amplitude,
  halfWidth: balance.sports.basketball.target.halfWidth,
};

const store = () => useGame.getState();
const actions = () => useGame.getState().actions;
const sport = () => useGame.getState().state.sports.basketball;
const appState = (s: AppStateStatus) => {
  if (!appListener) throw new Error('AppState listener not registered');
  appListener(s);
};
const advance = (ms: number) => jest.advanceTimersByTime(ms);

/** Steps the fake clock one tick at a time until `done` holds; fails after `maxMs`. */
function advanceUntil(done: () => boolean, maxMs = 60_000): void {
  let spent = 0;
  while (!done()) {
    if (spent > maxMs) throw new Error('condition not reached');
    advance(TICK_MS);
    spent += TICK_MS;
  }
}

/** Perfect accuracy and a quick fire rate, so (with the hoop held still) nearly every shot scores. */
function sharpshooter(): void {
  const s = store().state;
  const b = s.sports.basketball;
  useGame.setState({
    state: { ...s, sports: { ...s.sports, basketball: { ...b, upgrades: { ...b.upgrades, accuracy: balance.upgrades.maxLevel, fireRate: 10 } } } },
  });
}

function catchOn(): void {
  balance.catch.enabled = true;
  balance.sports.basketball.target.motion.amplitude = 0;
}

/** Starts a round and steps until the catch has started. */
function playToCatch(): E.CatchPlan {
  expect(actions().startRound()).toEqual({ ok: true });
  advanceUntil(() => store().stage === 'catch');
  const plan = store().catchPlan;
  expect(plan).not.toBeNull();
  return plan!;
}

/** The bonus of catching `count` drops in a row from the first. */
function bonusOfFirst(plan: E.CatchPlan, count: number): number {
  let bonus = 0;
  for (let i = 0; i < count; i++) bonus += plan.drops[i]!.value * E.comboMult(i + 1, balance);
  return bonus;
}

const allCaught = (plan: E.CatchPlan) => plan.drops.flatMap((d) => [d.index, 1]);

/** Catch time in seconds, as the play field reads it. */
const catchTime = () => {
  const c = store().catchClock;
  return ((c.pausedAt || Date.now()) - c.startMs) / 1000;
};

beforeAll(() => {
  jest.useFakeTimers();
  jest.setSystemTime(START);
  jest.spyOn(AppState, 'addEventListener').mockImplementation(((_type: string, listener: (s: AppStateStatus) => void) => {
    appListener = listener;
    return { remove: () => {} };
  }) as unknown as typeof AppState.addEventListener);
  actions().init();
});

afterAll(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
});

beforeEach(() => {
  // Back to a running app with a fresh game (also clears the store's module state for the round).
  appState('active');
  actions().resetGame();
  sharpshooter();
});

afterEach(() => {
  balance.catch.enabled = original.enabled;
  balance.sports.basketball.target.motion.amplitude = original.amplitude;
  balance.sports.basketball.target.halfWidth = original.halfWidth;
  actions().resetGame();
});

describe('setup', () => {
  it('registers the AppState listener and runs with __DEV__ on', () => {
    expect(appListener).not.toBeNull();
    expect(__DEV__).toBe(true);
    expect(store().ready).toBe(true);
  });
});

describe('catch off', () => {
  const enabled = balance.catch.enabled;
  beforeEach(() => {
    balance.catch.enabled = false;
  });
  afterEach(() => {
    balance.catch.enabled = enabled;
  });

  it('ends the round after the shoot with no bonus and pays the hits', () => {
    expect(balance.catch.enabled).toBe(false);
    const before = sport().money;
    expect(actions().startRound()).toEqual({ ok: true });
    expect(store().phase).toBe('playing');
    expect(store().stage).toBe('shoot');
    advance(balance.shootSeconds * 1000 - 200);
    expect(store().phase).toBe('playing');
    advance(400);
    const s = store();
    expect(s.phase).toBe('result');
    expect(s.stage).toBe('shoot');
    expect(s.catchPlan).toBeNull();
    expect(s.round!.finished).toBe(true);
    expect(s.result!.bonus).toBe(0);
    expect(s.result!.money).toBe(s.round!.money);
    expect(s.result!.hits).toBe(s.round!.hits);
    expect(sport().money).toBeCloseTo(before + s.round!.money, 9);
    expect(sport().lastRoundMoney).toBe(s.round!.money);
    expect(sport().roundsPlayed).toBe(1);
  });

  it('a first tick after the shoot pays the shots that were due', () => {
    const before = sport().money;
    actions().startRound();
    jest.setSystemTime(Date.now() + balance.shootSeconds * 1000 + 500);
    advance(TICK_MS);
    const s = store();
    expect(s.phase).toBe('result');
    expect(s.result!.shots).toBeGreaterThan(0);
    expect(s.result!.hits).toBeGreaterThan(0);
    expect(sport().money).toBeCloseTo(before + s.round!.money, 9);
  });
});

describe('catch on', () => {
  beforeEach(catchOn);

  it('a first tick after the shoot has ended still fires every shot due before the end', () => {
    // A normal round, for the number of shots the schedule holds.
    actions().startRound();
    advanceUntil(() => store().stage !== 'shoot');
    const normal = store().round!;
    expect(normal.shots).toBeGreaterThan(0);
    actions().resetGame();
    sharpshooter();
    // The UI thread stalls: the timers fire for the first time well after the shoot (a 3 s stall seen on a slow Android emulator).
    actions().startRound();
    jest.setSystemTime(Date.now() + balance.shootSeconds * 1000 + 500);
    advance(TICK_MS);
    const s = store();
    expect(s.stage).toBe('portal');
    expect(s.round!.shots).toBe(normal.shots);
    // Every scheduled shot before the end fired, each once: every limb's next shot is past the end.
    for (const at of s.round!.nextFireAt) expect(at).toBeGreaterThanOrEqual(s.round!.seconds);
    expect(s.round!.hits).toBeGreaterThan(0);
    expect(s.roundMoney).toBe(s.round!.money);
    // The late shots reach the catch: one drop per hit.
    advanceUntil(() => store().stage === 'catch');
    expect(store().catchPlan!.drops).toHaveLength(store().round!.hits);
  });

  it('a late backlog over the per-tick cap fires over several ticks before the portal', () => {
    // Six limbs at the top fire rate: hundreds of shots in the shoot, far over maxShotsPerTick.
    const st = store().state;
    const b = st.sports.basketball;
    const ball = b.limbBalls[0]!;
    useGame.setState({
      state: {
        ...st,
        sports: {
          ...st.sports,
          basketball: { ...b, limbs: 6, limbBalls: Array(6).fill(ball), upgrades: { ...b.upgrades, fireRate: balance.upgrades.maxLevel } },
        },
      },
    });
    actions().startRound();
    jest.setSystemTime(Date.now() + balance.shootSeconds * 1000 + 500);
    advance(TICK_MS);
    expect(store().stage).toBe('shoot');
    expect(store().round!.shots).toBe(balance.physics.maxShotsPerTick);
    expect(store().secondsLeft).toBe(0);
    advanceUntil(() => store().stage !== 'shoot', 2000);
    const r = store().round!;
    expect(store().stage).toBe('portal');
    expect(r.shots).toBeGreaterThan(3 * balance.physics.maxShotsPerTick);
    for (const at of r.nextFireAt) expect(at).toBeGreaterThanOrEqual(r.seconds);
  });

  it('runs shoot → portal → catch, with one drop per hit', () => {
    actions().startRound();
    const startedAt = store().round!.startedAt;
    advanceUntil(() => store().stage !== 'shoot');
    expect(store().stage).toBe('portal');
    expect(store().phase).toBe('playing');
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(balance.shootSeconds * 1000);
    const round = store().round!;
    expect(round.hits).toBeGreaterThan(0);
    const opensAtMs = startedAt + E.portalOpensAt(round, balance) * 1000;
    advance(opensAtMs - Date.now() - 2 * TICK_MS);
    expect(store().stage).toBe('portal');
    advanceUntil(() => store().stage === 'catch', 1000);
    expect(Date.now()).toBeGreaterThanOrEqual(opensAtMs);
    expect(Date.now()).toBeLessThan(opensAtMs + 2 * TICK_MS);
    const plan = store().catchPlan!;
    expect(plan.drops).toHaveLength(round.hits);
    // Started on the tick that crossed the opening (the last step may run past that tick by less than one tick).
    const clock = store().catchClock;
    expect(clock.pausedAt).toBe(0);
    expect(clock.startMs).toBeGreaterThanOrEqual(opensAtMs);
    expect(clock.startMs).toBeGreaterThan(Date.now() - TICK_MS);
    expect(clock.startMs).toBeLessThanOrEqual(Date.now());
    expect(store().combo).toBe(0);
  });

  it('pays every catch with its combo multiplier and ends once all are judged and endsAt is reached', () => {
    const before = sport().money;
    const plan = playToCatch();
    const round = store().round!;
    actions().reportCatch(allCaught(plan));
    const expected = bonusOfFirst(plan, plan.drops.length);
    expect(expected).toBeGreaterThan(0);
    expect(store().combo).toBe(plan.drops.length);
    expect(store().roundMoney).toBeCloseTo(round.money + expected, 9);
    // All judged, but the catch scene still plays until endsAt.
    advance(plan.endsAt * 1000 - (Date.now() - store().catchClock.startMs) - 2 * TICK_MS);
    expect(store().phase).toBe('playing');
    expect(store().stage).toBe('catch');
    advanceUntil(() => store().phase === 'result', 1000);
    expect(catchTime()).toBeGreaterThanOrEqual(plan.endsAt);
    expect(catchTime()).toBeLessThan(plan.endsAt + 0.1);
    const s = store();
    expect(s.result!.bonus).toBeCloseTo(expected, 9);
    expect(s.result!.money).toBeCloseTo(round.money + expected, 9);
    expect(s.result!.bestCombo).toBe(plan.drops.length);
    expect(s.combo).toBe(0);
    expect(s.catchPlan).toBeNull();
    expect(s.stage).toBe('shoot');
    expect(sport().money).toBeCloseTo(before + round.money + expected, 9);
    // The offline basis is the hit money only.
    expect(sport().lastRoundMoney).toBe(round.money);
  });

  it('a drop ends the combo and the next catch starts again at 1', () => {
    const plan = playToCatch();
    expect(plan.drops.length).toBeGreaterThanOrEqual(3);
    actions().reportCatch([0, 1, 1, 1]);
    expect(store().combo).toBe(2);
    actions().reportCatch([2, 0]);
    expect(store().combo).toBe(0);
    actions().reportCatch([3, 1]);
    expect(store().combo).toBe(1);
  });
});

describe('reportCatch ignores', () => {
  beforeEach(catchOn);

  it('reports outside the catch stage', () => {
    actions().startRound();
    actions().reportCatch([0, 1]);
    advanceUntil(() => store().stage === 'portal');
    actions().reportCatch([0, 1]);
    advanceUntil(() => store().stage === 'catch');
    const round = store().round!;
    // Nothing from the shoot or the portal was kept.
    expect(store().combo).toBe(0);
    expect(store().roundMoney).toBe(round.money);
    actions().reportCatch([0, 1]);
    expect(store().combo).toBe(1);
  });

  it('unknown, NaN, negative and fractional indexes', () => {
    const plan = playToCatch();
    const money = store().roundMoney;
    actions().reportCatch([NaN, 1, -1, 1, 0.5, 1, plan.drops.length, 1, 1e9, 1, Infinity, 1]);
    expect(store().combo).toBe(0);
    expect(store().roundMoney).toBe(money);
    // Index 0 is still open.
    actions().reportCatch([0, 1]);
    expect(store().combo).toBe(1);
  });

  it('drops already judged', () => {
    const plan = playToCatch();
    actions().reportCatch([0, 1, 1, 0]);
    const money = store().roundMoney;
    expect(store().combo).toBe(0);
    actions().reportCatch([0, 1, 1, 1]);
    expect(store().combo).toBe(0);
    expect(store().roundMoney).toBe(money);
    actions().reportCatch(allCaught(plan));
    advanceUntil(() => store().phase === 'result');
    // Only drops 2.. were paid, with a combo starting at 1 again.
    let expected = 0;
    for (let i = 2; i < plan.drops.length; i++) expected += plan.drops[i]!.value * E.comboMult(i - 1, balance);
    expected += plan.drops[0]!.value * E.comboMult(1, balance);
    expect(store().result!.bonus).toBeCloseTo(expected, 9);
  });

  it('an odd trailing index without a verdict', () => {
    playToCatch();
    actions().reportCatch([0]);
    expect(store().combo).toBe(0);
    expect(store().roundMoney).toBe(store().round!.money);
  });

  it('applies an out-of-order batch in index order, first verdict wins', () => {
    const plan = playToCatch();
    expect(plan.drops.length).toBeGreaterThanOrEqual(2);
    actions().reportCatch([1, 1, 0, 1]);
    expect(store().combo).toBe(2);
    expect(store().roundMoney).toBeCloseTo(store().round!.money + bonusOfFirst(plan, 2), 9);
    // A repeated index keeps its first verdict.
    actions().reportCatch([2, 0, 2, 1]);
    expect(store().combo).toBe(0);
  });

  it('a gap stops the batch; the rest waits for a later report', () => {
    const plan = playToCatch();
    expect(plan.drops.length).toBeGreaterThanOrEqual(4);
    actions().reportCatch([0, 1, 2, 1, 3, 1]);
    expect(store().combo).toBe(1);
    expect(store().roundMoney).toBeCloseTo(store().round!.money + bonusOfFirst(plan, 1), 9);
    // Drop 2 and 3 were not kept: they have to come again once 1 is reported.
    actions().reportCatch([1, 1]);
    expect(store().combo).toBe(2);
    actions().reportCatch([2, 1, 3, 1]);
    expect(store().combo).toBe(4);
    expect(store().roundMoney).toBeCloseTo(store().round!.money + bonusOfFirst(plan, 4), 9);
  });
});

describe('grace period', () => {
  beforeEach(catchOn);

  it('with no reports the round ends at endsAt + grace, every drop dropped', () => {
    const before = sport().money;
    const plan = playToCatch();
    const round = store().round!;
    const endMs = store().catchClock.startMs + plan.endsAt * 1000 + GRACE_MS;
    advance(endMs - Date.now() - 2 * TICK_MS);
    expect(store().stage).toBe('catch');
    advanceUntil(() => store().phase === 'result', 1000);
    expect(Date.now()).toBeGreaterThanOrEqual(endMs);
    expect(Date.now()).toBeLessThan(endMs + 2 * TICK_MS);
    expect(store().result!.bonus).toBe(0);
    expect(store().result!.bestCombo).toBe(0);
    expect(store().result!.money).toBe(round.money);
    expect(sport().money).toBeCloseTo(before + round.money, 9);
    expect(sport().lastRoundMoney).toBe(round.money);
  });

  it('a partial report: the rest counts as dropped after the grace period', () => {
    const plan = playToCatch();
    actions().reportCatch([0, 1, 1, 1]);
    advanceUntil(() => store().phase === 'result');
    expect(catchTime()).toBeGreaterThanOrEqual(plan.endsAt + GRACE_MS / 1000);
    expect(store().result!.bonus).toBeCloseTo(bonusOfFirst(plan, 2), 9);
    expect(store().result!.bestCombo).toBe(2);
  });
});

describe('zero hits with the catch on', () => {
  beforeEach(catchOn);

  it('has no portal: the round ends after the shoot', () => {
    // A hoop with no opening: nothing can go through it.
    balance.sports.basketball.target.halfWidth = 0;
    actions().startRound();
    const stages = new Set<string>();
    advanceUntil(() => {
      stages.add(store().stage);
      return store().phase === 'result';
    });
    const s = store();
    expect(s.round!.shots).toBeGreaterThan(0);
    expect(s.round!.hits).toBe(0);
    expect([...stages]).toEqual(['shoot']);
    expect(s.result!.money).toBe(0);
    expect(s.result!.bonus).toBe(0);
    expect(Date.now() - s.round!.startedAt).toBeLessThan(balance.shootSeconds * 1000 + 2 * TICK_MS);
  });
});

describe('background', () => {
  /** A full round first, so lastRoundMoney has a value that a left round must keep. */
  function playFullRound(): number {
    actions().startRound();
    advanceUntil(() => store().phase === 'result');
    const last = sport().lastRoundMoney;
    expect(last).toBeGreaterThan(0);
    return last;
  }

  it('during the shoot settles once with the hits so far and keeps the offline basis', () => {
    const last = playFullRound();
    actions().startRound();
    advance(3000);
    const round = store().round!;
    expect(round.hits).toBeGreaterThan(0);
    const before = sport().money;
    const played = sport().roundsPlayed;
    appState('background');
    const s = store();
    expect(s.phase).toBe('result');
    expect(s.result!.money).toBe(round.money);
    expect(s.result!.bonus).toBe(0);
    expect(sport().money).toBeCloseTo(before + round.money, 9);
    expect(sport().roundsPlayed).toBe(played + 1);
    expect(sport().lastRoundMoney).toBe(last);
    advance(balance.shootSeconds * 1000 + 5000);
    expect(store().phase).toBe('result');
    expect(sport().roundsPlayed).toBe(played + 1);
    expect(sport().money).toBeCloseTo(before + round.money, 9);
  });

  it('during the catch settles once with the bonuses so far, the rest dropped', () => {
    catchOn();
    const last = playFullRound();
    const plan = playToCatch();
    const round = store().round!;
    actions().reportCatch([0, 1, 1, 1]);
    const before = sport().money;
    const played = sport().roundsPlayed;
    appState('background');
    const bonus = bonusOfFirst(plan, 2);
    const s = store();
    expect(s.phase).toBe('result');
    expect(s.result!.bonus).toBeCloseTo(bonus, 9);
    expect(s.result!.money).toBeCloseTo(round.money + bonus, 9);
    expect(s.result!.bestCombo).toBe(2);
    expect(s.catchPlan).toBeNull();
    expect(sport().money).toBeCloseTo(before + round.money + bonus, 9);
    expect(sport().lastRoundMoney).toBe(last);
    advance((plan.endsAt + 5) * 1000);
    expect(sport().roundsPlayed).toBe(played + 1);
    expect(sport().money).toBeCloseTo(before + round.money + bonus, 9);
  });

  it('during the portal settles with the hits and no bonus', () => {
    catchOn();
    actions().startRound();
    advanceUntil(() => store().stage === 'portal');
    const round = store().round!;
    appState('background');
    expect(store().phase).toBe('result');
    expect(store().result!.money).toBe(round.money);
    expect(store().result!.bonus).toBe(0);
    expect(sport().lastRoundMoney).toBe(0);
  });
});

describe('inactive', () => {
  beforeEach(catchOn);

  it('during the catch pauses it; active shifts the clock by the pause', () => {
    const plan = playToCatch();
    advance(500);
    const startMs = store().catchClock.startMs;
    const pauseAt = Date.now();
    appState('inactive');
    expect(store().catchClock).toEqual({ startMs, pausedAt: pauseAt });
    const frozen = catchTime();
    const pauseMs = Math.round((plan.endsAt + 10) * 1000);
    advance(pauseMs);
    expect(store().phase).toBe('playing');
    expect(store().stage).toBe('catch');
    expect(catchTime()).toBeCloseTo(frozen, 9);
    // Reports during the pause still count.
    actions().reportCatch([0, 1]);
    expect(store().combo).toBe(1);
    appState('active');
    expect(store().catchClock).toEqual({ startMs: startMs + pauseMs, pausedAt: 0 });
    expect(catchTime()).toBeCloseTo(frozen, 9);
    // The catch now ends a full grace period after endsAt on the shifted clock.
    const endMs = startMs + pauseMs + plan.endsAt * 1000 + GRACE_MS;
    advance(endMs - Date.now() - 2 * TICK_MS);
    expect(store().stage).toBe('catch');
    advanceUntil(() => store().phase === 'result', 1000);
    expect(store().result!.bonus).toBeCloseTo(bonusOfFirst(plan, 1), 9);
  });

  it('during the shoot lets the shoot run; the portal waits and its pause delays the opening', () => {
    actions().startRound();
    const startedAt = store().round!.startedAt;
    advance(Math.round((balance.shootSeconds * 1000) / 2));
    appState('inactive');
    expect(store().stage).toBe('shoot');
    const shotsAtPause = store().round!.shots;
    advanceUntil(() => store().stage !== 'shoot');
    expect(store().stage).toBe('portal');
    expect(store().round!.shots).toBeGreaterThan(shotsAtPause);
    const portalAt = Date.now();
    const round = store().round!;
    const opensAtMs = startedAt + E.portalOpensAt(round, balance) * 1000;
    // Long past the opening, still waiting.
    const activeAt = opensAtMs + 5000;
    advance(activeAt - Date.now());
    expect(store().stage).toBe('portal');
    expect(store().catchPlan).toBeNull();
    appState('active');
    // The pause began on the first portal tick (portalAt or one tick later), so the portal opens that much later.
    const earliest = opensAtMs + (activeAt - portalAt - TICK_MS);
    const latest = opensAtMs + (activeAt - portalAt);
    advance(earliest - Date.now() - 2 * TICK_MS);
    expect(store().stage).toBe('portal');
    advanceUntil(() => store().stage === 'catch', 1000);
    expect(Date.now()).toBeGreaterThanOrEqual(earliest);
    expect(Date.now()).toBeLessThan(latest + 2 * TICK_MS);
    expect(store().catchClock.pausedAt).toBe(0);
  });

  it('a second active does not shift the catch clock again', () => {
    playToCatch();
    appState('inactive');
    advance(2000);
    appState('active');
    const clock = store().catchClock;
    advance(1000);
    appState('active');
    expect(store().catchClock).toEqual(clock);
  });

  it('inactive then background in the catch (the iOS sequence) settles once; the next round runs unpaused', () => {
    const plan = playToCatch();
    actions().reportCatch([0, 1]);
    appState('inactive');
    advance(500);
    const played = sport().roundsPlayed;
    appState('background');
    expect(store().phase).toBe('result');
    expect(store().result!.bonus).toBeCloseTo(bonusOfFirst(plan, 1), 9);
    expect(sport().roundsPlayed).toBe(played + 1);
    advance(10_000);
    appState('active');
    expect(sport().roundsPlayed).toBe(played + 1);
    const next = playToCatch();
    expect(store().catchClock.pausedAt).toBe(0);
    const endMs = store().catchClock.startMs + next.endsAt * 1000 + GRACE_MS;
    advanceUntil(() => store().phase === 'result');
    expect(Date.now()).toBeLessThan(endMs + 2 * TICK_MS);
  });

  it('during the portal delays the opening by the pause', () => {
    actions().startRound();
    const startedAt = store().round!.startedAt;
    advanceUntil(() => store().stage === 'portal');
    const opensAtMs = startedAt + E.portalOpensAt(store().round!, balance) * 1000;
    advance(100);
    appState('inactive');
    const pauseMs = 3000;
    advance(pauseMs);
    appState('active');
    advance(opensAtMs + pauseMs - Date.now() - 2 * TICK_MS);
    expect(store().stage).toBe('portal');
    advanceUntil(() => store().stage === 'catch', 1000);
    expect(Date.now()).toBeGreaterThanOrEqual(opensAtMs + pauseMs);
    expect(Date.now()).toBeLessThan(opensAtMs + pauseMs + 2 * TICK_MS);
  });
});

describe('devPlayRoundNow', () => {
  beforeEach(catchOn);

  it('with a catcher that catches all pays the bonus', () => {
    const before = sport().money;
    let seen: E.CatchPlan | null = null;
    const status = actions().devPlayRoundNow(
      () => 0,
      (plan) => {
        seen = plan;
        return plan.drops.map(() => true);
      },
    );
    expect(status).toEqual({ ok: true });
    const s = store();
    expect(s.phase).toBe('result');
    expect(seen).not.toBeNull();
    const plan = seen as unknown as E.CatchPlan;
    expect(plan.drops).toHaveLength(s.round!.hits);
    expect(s.result!.bonus).toBeGreaterThan(0);
    expect(s.result!.bonus).toBeCloseTo(bonusOfFirst(plan, plan.drops.length), 9);
    expect(s.result!.bestCombo).toBe(plan.drops.length);
    expect(sport().money).toBeCloseTo(before + s.round!.money + s.result!.bonus, 9);
    expect(sport().lastRoundMoney).toBe(s.round!.money);
  });

  it('without a catcher catches nothing', () => {
    expect(actions().devPlayRoundNow(() => 0)).toEqual({ ok: true });
    expect(store().round!.hits).toBeGreaterThan(0);
    expect(store().result!.bonus).toBe(0);
  });
});
