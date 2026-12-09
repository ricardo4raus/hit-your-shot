/**
 * Pure helpers of the catch scene (docs/game-design.md "Where a ball falls", "The catch basket"): the screen layout, the lane mapping, the
 * fall curve and the packing of the catch plan into one flat number array for the UI thread. Everything the frame loop calls is a
 * worklet; nothing here allocates per call except packDrops and catchLayout, which run once per catch or per screen size.
 */
import type { CatchPlan } from '@/engine';

/** Numbers per drop in the packed array: lane, dropAt, landAt, radius (meters). */
export const DROP_STRIDE = 4;
export const D_LANE = 0;
export const D_DROP = 1;
export const D_LAND = 2;
export const D_RADIUS = 3;

/** The drops in index order as [lane, dropAt, landAt, radius, ...]. Non-finite numbers become 0 (lane) or are kept in order (times). */
export function packDrops(plan: CatchPlan): number[] {
  const drops = [...plan.drops].sort((a, b) => a.index - b.index);
  const out: number[] = new Array(drops.length * DROP_STRIDE);
  for (let i = 0; i < drops.length; i++) {
    const d = drops[i]!;
    const o = i * DROP_STRIDE;
    out[o + D_LANE] = Number.isFinite(d.lane) ? Math.max(-1, Math.min(1, d.lane)) : 0;
    out[o + D_DROP] = d.dropAt;
    out[o + D_LAND] = d.landAt;
    out[o + D_RADIUS] = d.radius > 0 ? d.radius : 0;
  }
  return out;
}

export interface CatchLayout {
  /** Screen x of lane 0 and the points from lane 0 to lane ±1. */
  cx: number;
  fallHalf: number;
  /** The portal ring: center y and half axes. Balls leave it at portalY. */
  portalY: number;
  portalRx: number;
  portalRy: number;
  /** Where a ball is judged: the basket's rim. */
  rimY: number;
  /** The floor's top edge; the basket stands on it. */
  floorY: number;
  /** Half of the basket's opening in points (catch.basketHalfWidth of the fall width). */
  basketHalf: number;
  /** Points per meter of ball radius: a regulation ball of the sport is BALL_PT on screen. */
  ballScale: number;
}

/** A regulation ball's radius on screen, points. */
export const BALL_PT = 13;
/** Lanes ±1 sit this far inside the screen edges, so the basket can reach every ball and a ball is never cut by the edge. */
const EDGE = 38;
/** The basket's height from its rim to the floor, points. */
export const BASKET_H = 58;

/**
 * The scene's layout for a screen: the portal just under the top bar (topInset + 88), the basket's rim at 72% of the usable height,
 * the floor under the basket.
 */
export function catchLayout(
  width: number,
  height: number,
  topInset: number,
  bottomInset: number,
  basketHalfWidth: number,
  ballRadius: number,
): CatchLayout {
  const cx = width / 2;
  const fallHalf = Math.max(40, cx - EDGE);
  const portalY = topInset + 96;
  const usable = height - topInset - bottomInset;
  const rimY = topInset + usable * 0.72;
  const floorY = rimY + BASKET_H;
  return {
    cx,
    fallHalf,
    portalY,
    portalRx: fallHalf + 22,
    portalRy: Math.max(14, 0.16 * (fallHalf + 22)),
    rimY,
    floorY,
    basketHalf: basketHalfWidth * fallHalf,
    ballScale: BALL_PT / (ballRadius > 0 ? ballRadius : 0.1),
  };
}

/** Screen x of a lane. */
export function laneX(lane: number, cx: number, fallHalf: number): number {
  'worklet';
  return cx + lane * fallHalf;
}

/** The lane under a screen x, clamped to [-1, 1]. */
export function laneFromX(x: number, cx: number, fallHalf: number): number {
  'worklet';
  if (!(fallHalf > 0)) return 0;
  const lane = (x - cx) / fallHalf;
  return lane > 1 ? 1 : lane < -1 ? -1 : lane === lane ? lane : 0;
}

/** Share of the fall's start speed: the ball leaves the portal already moving, then gravity takes over. */
const START = 0.3;

/**
 * The fall: 0 at the portal, 1 at the basket's rim, for u = fall time / fallSec. A ball leaves the portal moving and speeds up like a
 * thrown one. Past u = 1 (a dropped ball) the same curve continues, so the ball keeps falling at its speed.
 */
export function fallAt(u: number): number {
  'worklet';
  const v = u < 0 ? 0 : u;
  return START * v + (1 - START) * v * v;
}

/** Screen y of a ball u of the way through its fall. */
export function fallY(u: number, portalY: number, rimY: number): number {
  'worklet';
  return portalY + (rimY - portalY) * fallAt(u);
}

/** The combo step index (into catch.combo) for a combo count: the last step with from <= count; -1 for count < 1. */
export function comboStep(count: number, steps: readonly number[]): number {
  'worklet';
  let k = -1;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i]! > count) break;
    k = i;
  }
  return k;
}
