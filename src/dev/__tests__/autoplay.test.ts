/**
 * The test panel's rounds and bot run through the real store. The services are replaced with an in-memory save, silent audio and the
 * fake ads, and the UI feedback module with no-ops, so the store runs in Jest as it does in the app.
 */
import * as E from '@/engine';

const saved: { data: string | null } = { data: null };
const audioEnabled: boolean[] = [];
const hapticsGetters: (() => boolean)[] = [];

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
    audio: { play: () => {}, setEnabled: (on: boolean) => audioEnabled.push(on) },
  },
}));

jest.mock('@/ui/feedback', () => ({
  cancelMoneyPulses: () => {},
  heavyHaptic: () => {},
  mediumHaptic: () => {},
  tickHaptic: () => {},
  setHapticsGetter: (g: () => boolean) => hapticsGetters.push(g),
}));

// Imported after the mocks.
import { autoPlay, instantRound, stopAutoPlay } from '../autoplay';
import { balance, useGame } from '@/store/game';

const sport = () => useGame.getState().state.sports[useGame.getState().state.currentSport];

// init() starts the store's save loop with setInterval; those intervals are cleared at the end so Jest can exit.
const intervals: ReturnType<typeof setInterval>[] = [];

beforeAll(() => {
  const real = global.setInterval;
  const spy = jest.spyOn(global, 'setInterval').mockImplementation(((fn: () => void, ms?: number) => {
    const id = real(fn, ms);
    intervals.push(id);
    return id;
  }) as typeof setInterval);
  useGame.getState().actions.init();
  spy.mockRestore();
});

beforeEach(() => {
  useGame.getState().actions.resetGame();
  audioEnabled.length = 0;
  hapticsGetters.length = 0;
});

afterAll(() => {
  for (const id of intervals) clearInterval(id);
});

describe('instant round', () => {
  it('plays a whole round at once and pays it like a live round', () => {
    const before = sport().money;
    expect(instantRound()).toEqual({ ok: true });
    const s = useGame.getState();
    expect(s.phase).toBe('result');
    expect(s.result).not.toBeNull();
    expect(s.result!.shots).toBeGreaterThan(0);
    expect(sport().money).toBe(before + s.result!.money);
    expect(sport().roundsPlayed).toBe(1);
  });

  it('saves the round', () => {
    instantRound();
    const loaded = E.deserialize(saved.data!, balance);
    expect(loaded?.sports[loaded.currentSport].roundsPlayed).toBe(1);
  });

  it('a throw during the round pays nothing and leaves the state as it was', () => {
    const before = useGame.getState().state;
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    // The aim is asked only with the catch off (the portal round shoots straight); the catcher is asked when balls scored.
    const status = useGame.getState().actions.devPlayRoundNow(
      () => {
        throw new Error('aim broke');
      },
      () => {
        throw new Error('catcher broke');
      },
    );
    warn.mockRestore();
    expect(status).toEqual({ ok: false, error: 'failed' });
    expect(useGame.getState().state).toBe(before);
    expect(useGame.getState().phase).toBe('idle');
  });

  it('hands the store a catcher that judges every drop of a plan', () => {
    const actions = useGame.getState().actions;
    const spy = jest.spyOn(actions, 'devPlayRoundNow');
    instantRound();
    const catcher = spy.mock.calls[0]?.[1];
    spy.mockRestore();
    expect(catcher).toBeDefined();
    const plan = E.planCatch(
      [0, 0.3, 0.6].map((eventSec) => ({ eventSec, cross: 0, value: 1, radius: 0.1, ballId: 'foam' })),
      balance,
    );
    const caught = catcher!(plan);
    expect(caught).toHaveLength(3);
    for (const c of caught) expect(typeof c).toBe('boolean');
  });

  it('is refused while a live round plays', () => {
    expect(useGame.getState().actions.startRound()).toEqual({ ok: true });
    expect(instantRound()).toEqual({ ok: false, error: 'invalid' });
    useGame.getState().actions.resetGame();
  });
});

describe('add money', () => {
  it('adds to the current sport and refuses nonsense', () => {
    const { devAddMoney } = useGame.getState().actions;
    expect(devAddMoney(1000)).toEqual({ ok: true });
    expect(sport().money).toBe(1000);
    expect(devAddMoney(-5).ok).toBe(false);
    expect(devAddMoney(Number.NaN).ok).toBe(false);
    expect(devAddMoney(Number.POSITIVE_INFINITY).ok).toBe(false);
  });
});

describe('auto-play', () => {
  it('plays rounds, buys through the store and leaves a valid game', async () => {
    const res = await autoPlay(60);
    expect(res.rounds).toBe(60);
    expect(res.error).toBeUndefined();
    expect(res.purchases).toBeGreaterThan(0);
    expect(sport().roundsPlayed).toBe(60);
    const levels = Object.values(sport().upgrades).reduce((a, b) => a + b, 0);
    expect(levels).toBeGreaterThan(0);
    // The saved game loads back as the store holds it.
    expect(E.deserialize(saved.data!, balance)).toEqual(useGame.getState().state);
  });

  it('mutes sound and haptics while it runs and restores the settings after', async () => {
    const { setSetting } = useGame.getState().actions;
    setSetting('sound', false);
    setSetting('haptics', true);
    audioEnabled.length = 0;
    await autoPlay(2);
    expect(audioEnabled[0]).toBe(false);
    expect(hapticsGetters[0]!()).toBe(false);
    setSetting('sound', true);
    audioEnabled.length = 0;
    await autoPlay(2);
    expect(audioEnabled).toEqual([false, true]);
    expect(hapticsGetters[hapticsGetters.length - 1]!()).toBe(true);
  });

  it('refuses a second run while one is going, and stops when asked', async () => {
    // Real time passes during the first run's rounds, so it yields; the second call lands while it waits.
    const first = autoPlay(1000);
    const second = await autoPlay(5);
    expect(second.error).toBe('already_running');
    stopAutoPlay();
    const res = await first;
    expect(res.error).toBe('stopped');
    expect(res.rounds).toBeLessThan(1000);
  });

  it('stops when the game is started over meanwhile', async () => {
    const run = autoPlay(1000);
    await new Promise((r) => setTimeout(r, 0));
    useGame.getState().actions.resetGame();
    const res = await run;
    expect(res.error).toBe('game_reset');
    expect(sport().roundsPlayed).toBe(0);
  });

  it('stops early when a round is refused', async () => {
    useGame.setState({ busy: true });
    const res = await autoPlay(5);
    useGame.setState({ busy: false });
    expect(res.rounds).toBe(0);
    expect(res.error).toBe('invalid');
    // The sound comes back on the early exit too.
    expect(audioEnabled[audioEnabled.length - 1]).toBe(true);
  });
});
