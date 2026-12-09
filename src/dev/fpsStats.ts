/**
 * Development only: the frame statistics of the FPS meter (FpsMeter.tsx). Frames are kept in a fixed ring of (timestamp, frame time) on
 * the UI thread; these functions record one and read the average frame rate and the worst frame over a window. Worklets, no allocation.
 */

/** Frames kept: enough for 2 s at 120 Hz. */
export const RING = 256;

export interface FrameRing {
  /** Timestamps (ms) and frame times (ms), RING each. */
  at: number[];
  dt: number[];
  /** Where the next frame goes, and how many are stored (up to RING). */
  head: number;
  size: number;
}

export function makeRing(): FrameRing {
  return {
    at: new Array<number>(RING).fill(0),
    dt: new Array<number>(RING).fill(0),
    head: 0,
    size: 0,
  };
}

export function recordFrame(r: FrameRing, at: number, dt: number): void {
  'worklet';
  r.at[r.head] = at;
  r.dt[r.head] = dt;
  r.head = (r.head + 1) % RING;
  if (r.size < RING) r.size++;
}

/** Average frames per second and the longest frame (ms) among the frames of the last `windowMs`. Zeros with no frame. */
export function frameStats(r: FrameRing, now: number, windowMs: number, out: { fps: number; worst: number }): void {
  'worklet';
  let sum = 0;
  let worst = 0;
  let n = 0;
  for (let k = 0; k < r.size; k++) {
    const i = (r.head - 1 - k + RING) % RING;
    if (now - r.at[i]! > windowMs) break;
    const d = r.dt[i]!;
    sum += d;
    if (d > worst) worst = d;
    n++;
  }
  out.fps = sum > 0 ? (1000 * n) / sum : 0;
  out.worst = worst;
}
