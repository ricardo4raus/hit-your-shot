/**
 * Haptics behind the player's setting, and the money counter's pop (now or at a future hit's time). Never throws. The setting is read
 * through a getter so this file does not import the store.
 */
import * as Haptics from 'expo-haptics';
import { makeMutable, withSequence, withTiming } from 'react-native-reanimated';

/** Scale of the money counter in the top bar; the play field pops it on a hit, the top bar animates with it. */
export const moneyPulse = makeMutable(1);
let lastPulseAt = 0;
const PULSE_MIN_GAP_MS = 110;

/** A hit happened: the money counter pops 1.12 and settles. Throttled, so a flood of hits is one steady pulse. */
export function pulseMoney(now: number): void {
  if (now - lastPulseAt < PULSE_MIN_GAP_MS) return;
  lastPulseAt = now;
  moneyPulse.value = withSequence(withTiming(1.12, { duration: 70 }), withTiming(1, { duration: 160 }));
}

/** Pops waiting for their hit time: wall time -> timer. Cleared by cancelMoneyPulses when the round goes away. */
const scheduled = new Map<number, ReturnType<typeof setTimeout>>();

/**
 * A hit will happen at wall time `atMs` (shots are resolved when fired, the ball lands later): the money counter pops then. Throttled like
 * pulseMoney, on the hit times, so a flood of future hits schedules one timer per gap, not one per hit, in any arrival order.
 */
export function pulseMoneyAt(atMs: number): void {
  const delay = atMs - Date.now();
  if (delay <= 0) {
    pulseMoney(Date.now());
    return;
  }
  for (const at of scheduled.keys()) if (Math.abs(atMs - at) < PULSE_MIN_GAP_MS) return;
  const timer = setTimeout(() => {
    scheduled.delete(atMs);
    pulseMoney(Date.now());
  }, delay);
  scheduled.set(atMs, timer);
}

/** The round ended without its balls landing (abandoned, game reset): no pop for balls that are no longer drawn. */
export function cancelMoneyPulses(): void {
  for (const timer of scheduled.values()) clearTimeout(timer);
  scheduled.clear();
}

let enabled = (): boolean => true;

/** The store registers its settings getter once at init. */
export function setHapticsGetter(get: () => boolean): void {
  enabled = get;
}

/** A press, a purchase. */
export function lightHaptic(): void {
  if (enabled()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
}

/** A hit tick: soft, may be called often but the store throttles it. */
export function tickHaptic(): void {
  if (enabled()) Haptics.selectionAsync().catch(() => {});
}

/** A new best round. */
export function mediumHaptic(): void {
  if (enabled()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
}

/** A character walks in. */
export function heavyHaptic(): void {
  if (enabled()) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
}
