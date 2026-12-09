/**
 * Test panel helpers (development builds only; docs/dev-notes.md "Test panel"). The simulator's bot (tools/sim/core.ts) plays through the
 * real store: rounds go through `devPlayRoundNow` (the live round's rules, offers and save, without the clock or the animation) and every
 * purchase through the same store actions the buttons call. In the portal round the bot catches like the simulator's average catcher
 * (tools/sim/catcher.ts). Sound and haptics stay off while it runs.
 */
import { catcherFor } from '../../tools/sim/catcher';
import { botAim, spend } from '../../tools/sim/core';
import { createRng, type CatchPlan, type GameState, type RoundState } from '@/engine';
import { services } from '@/services';
import { balance, useGame, type ActionStatus } from '@/store/game';
import { setHapticsGetter } from '@/ui/feedback';

/** The bot's aim error in degrees, as in `npm run simulate`. */
const SKILL_DEG = 4;
/** Estimate samples for the bot's buying choices: fewer than the simulator's 64, enough to rank the options. */
const ESTIMATE_SAMPLES = 16;
/** Hand the JS thread back to the UI this often, so the progress line draws and touches still work. */
const YIELD_EVERY_MS = 100;
export const MAX_AUTOPLAY_ROUNDS = 1000;

const aimRng = createRng(Date.now() >>> 0);
const aimAt = (state: GameState, round: RoundState, t: number) => botAim(state, balance, round.targetPhase, t, SKILL_DEG, aimRng);
/** The simulator's average catcher; its slips come from its own rng. */
const averageCatcher = catcherFor('average', createRng((Date.now() >>> 0) ^ 0x9e3779b9));
const botCatch = (plan: CatchPlan) => averageCatcher(plan, balance);

/** One round at once with the bot's aim and, in the portal round, its catch. */
export function instantRound(): ActionStatus {
  return useGame.getState().actions.devPlayRoundNow(aimAt, botCatch);
}

/** The bot's purchases after a round, made through the store's actions. Returns how many went through. */
function botBuys(): number {
  const { state, actions } = useGame.getState();
  const plan = spend(state, balance, ESTIMATE_SAMPLES).bought;
  let made = 0;
  for (const p of plan) {
    let status: ActionStatus;
    if (p.kind === 'upgrade') status = actions.buyUpgrade(p.id);
    else if (p.kind === 'character') status = actions.buyCharacter();
    else {
      status = actions.buyBall(p.id);
      if (status.ok) status = actions.assignAllLimbs(p.id);
    }
    if (!status.ok) break;
    made++;
  }
  return made;
}

export interface AutoPlayResult {
  rounds: number;
  purchases: number;
  ms: number;
  /** Why it stopped early, if it did. */
  error?: string;
}

/** One auto-play at a time; `stopAutoPlay` asks the running one to stop at its next yield. */
let running = false;
let stopRequested = false;

/** Asks a running auto-play to stop (the test panel calls it when Settings closes). No-op when none runs. */
export function stopAutoPlay(): void {
  if (running) stopRequested = true;
}

const roundsPlayed = () => {
  const s = useGame.getState().state;
  return s.sports[s.currentSport].roundsPlayed;
};

/**
 * Plays `rounds` instant rounds, the bot buying after each like the simulator. Yields to the UI every YIELD_EVERY_MS so `onProgress`
 * can draw. Stops early, with `error` set, when a round is refused (an offline panel or an ad on screen), when `stopAutoPlay` is
 * called, when the game was started over meanwhile, or when something throws. A second call while one runs is refused.
 */
export async function autoPlay(rounds: number, onProgress?: (done: number) => void): Promise<AutoPlayResult> {
  const started = Date.now();
  if (running) return { rounds: 0, purchases: 0, ms: 0, error: 'already_running' };
  running = true;
  stopRequested = false;
  const n = Math.max(0, Math.min(MAX_AUTOPLAY_ROUNDS, Math.floor(rounds)));
  let done = 0;
  let purchases = 0;
  let error: string | undefined;
  let yieldedAt = started;
  services.audio.setEnabled(false);
  setHapticsGetter(() => false);
  try {
    while (done < n) {
      const status = instantRound();
      if (!status.ok) {
        error = status.error;
        break;
      }
      done++;
      purchases += botBuys();
      if (Date.now() - yieldedAt >= YIELD_EVERY_MS) {
        onProgress?.(done);
        const before = roundsPlayed();
        await new Promise((resolve) => setTimeout(resolve, 0));
        yieldedAt = Date.now();
        if (stopRequested) {
          error = 'stopped';
          break;
        }
        // "Start over" while the UI had the thread: the bot must not play on into the new game.
        if (roundsPlayed() < before) {
          error = 'game_reset';
          break;
        }
      }
    }
  } catch (err) {
    console.warn('auto-play failed', err);
    error = err instanceof Error ? err.message : 'failed';
  } finally {
    services.audio.setEnabled(useGame.getState().state.settings.sound);
    setHapticsGetter(() => useGame.getState().state.settings.haptics);
    running = false;
    stopRequested = false;
  }
  return { rounds: done, purchases, ms: Date.now() - started, error };
}
