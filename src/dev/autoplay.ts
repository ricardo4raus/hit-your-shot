/**
 * Test panel helpers (development builds only; docs/dev-notes.md "Test panel"). The simulator's bot (tools/sim/core.ts) plays through the
 * real store: rounds go through `devPlayRoundNow` (the live round's rules, offers and save, without the clock or the animation) and every
 * purchase through the same store actions the buttons call. Sound and haptics stay off while it runs.
 */
import { botAim, spend } from '../../tools/sim/core';
import { createRng, type GameState, type RoundState } from '@/engine';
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

/** One round at once with the bot's aim. */
export function instantRound(): ActionStatus {
  return useGame.getState().actions.devPlayRoundNow(aimAt);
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

/**
 * Plays `rounds` instant rounds, the bot buying after each like the simulator. Yields to the UI every YIELD_EVERY_MS so `onProgress`
 * can draw. Stops early when a round is refused (an offline panel or an ad on screen, for example).
 */
export async function autoPlay(rounds: number, onProgress?: (done: number) => void): Promise<AutoPlayResult> {
  const n = Math.max(0, Math.min(MAX_AUTOPLAY_ROUNDS, Math.floor(rounds)));
  const started = Date.now();
  let done = 0;
  let purchases = 0;
  let error: string | undefined;
  let yieldedAt = started;
  services.audio.setEnabled(false);
  setHapticsGetter(() => false);
  try {
    for (; done < n; ) {
      const status = instantRound();
      if (!status.ok) {
        error = status.error;
        break;
      }
      done++;
      purchases += botBuys();
      if (Date.now() - yieldedAt >= YIELD_EVERY_MS) {
        onProgress?.(done);
        await new Promise((resolve) => setTimeout(resolve, 0));
        yieldedAt = Date.now();
      }
    }
  } finally {
    services.audio.setEnabled(useGame.getState().state.settings.sound);
    setHapticsGetter(() => useGame.getState().state.settings.haptics);
  }
  return { rounds: done, purchases, ms: Date.now() - started, error };
}
