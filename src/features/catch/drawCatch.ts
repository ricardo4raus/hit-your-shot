/**
 * One frame of the catch scene's moving parts, built on the UI thread from the catch time alone (docs/design-rules.md section 9.1):
 * the balls falling out of the portal, a caught ball sinking behind the basket's front, a dropped ball falling past and shrinking away,
 * the small ring and sparks of a catch, and the popup word slots. Everything is batched into a few paths (the ball look of
 * play/layers/ballLook.tsx); only the drops still drawn are visited (run.live moves past finished ones, the loop stops at the first drop
 * that has not left the portal yet). Pure function of (run, ct): a paused catch draws the same frame. When nothing is drawn (before the
 * first drop, the pause at the end, the swoosh out) the previous empty frame is kept instead of building new empty paths.
 */
import { Skia, type SkPath } from '@shopify/react-native-skia';

import { addBall, detachBall, makeBall, type BallPathSet } from '../play/layers/ballLook';
import { D_DROP, D_LAND, D_LANE, D_RADIUS, DROP_STRIDE, fallY, laneX, type CatchLayout } from './fall';
import { MAX_WORDS, WORD_STRIDE, type CatchRun } from './run';

/** A ball grows out of the portal over this many seconds. */
const EMERGE_SEC = 0.12;
/** A caught ball sinks behind the basket's front over this many seconds. */
const SINK_SEC = 0.12;
/** The catch's ring and sparks last this long. */
const POP_SEC = 0.36;
/** A dropped ball falls on and shrinks away over this many seconds. */
const DROP_SEC = 0.45;
/** At most this many catch pops are drawn at once; a flood of catches shares them. */
const MAX_POPS = 18;
const SPARKS = 6;
/** Above this many balls on screen the markings are left out (they cost the most path commands). */
const MARK_MAX = 120;
/** How long the basket dips after a catch, and how far (points). */
const DIP_SEC = 0.16;
export const DIP_PT = 4;
/** How long a popup word shows, seconds. */
export const WORD_SEC = 1.05;
/** Popup words stay this far from the screen edges, and sit this far over the basket's rim (points). */
const WORD_MARGIN = 16;
const WORD_LIFT = 118;

export interface CatchFrame {
  /** Falling balls and caught ones sinking into the basket. */
  ball: BallPathSet;
  /** Dropped balls, drawn fainter. */
  dropped: BallPathSet;
  ring: SkPath;
  spark: SkPath;
  /** 0..1 dip of the basket after a catch. */
  dip: number;
  /** Catch time in ms (the portal's swirl turns with it). */
  ctMs: number;
  /** Per word slot: [step index (-1 none), x, y, scale, opacity] × MAX_WORDS. */
  words: number[];
  /** Balls drawn this frame. */
  count: number;
  /** Nothing is drawn: no ball, ring, spark, dip or word. */
  quiet: boolean;
}

function hash(a: number, b: number): number {
  'worklet';
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

export function emptyFrame(): CatchFrame {
  'worklet';
  const e = Skia.PathBuilder.Make();
  const ball = detachBall(makeBall());
  const dropped = detachBall(makeBall());
  const words: number[] = [];
  for (let i = 0; i < MAX_WORDS; i++) words.push(-1, 0, 0, 1, 0);
  return {
    ball,
    dropped,
    ring: e.detach(),
    spark: Skia.PathBuilder.Make().detach(),
    dip: 0,
    ctMs: 0,
    words,
    count: 0,
    quiet: true,
  };
}

export interface DrawArgs {
  L: CatchLayout;
  /** BALL_KIND of the sport's ball. */
  kind: number;
  /** Word widths at the popup font size, by combo step index (0 for steps without a word). */
  wordW: number[];
  /** Popup font scale. */
  wordScale: number;
  reduced: boolean;
}

/** Whether this frame draws nothing: no drop has left the portal past the finished ones, no basket dip, no word. */
function isIdle(run: CatchRun, ct: number): boolean {
  'worklet';
  if (run.live < run.n && run.drops[run.live * DROP_STRIDE + D_DROP]! <= ct) return false;
  if (run.lastCatchAt >= 0 && ct - run.lastCatchAt < DIP_SEC) return false;
  for (let w = 0; w < MAX_WORDS; w++) {
    const o = w * WORD_STRIDE;
    const age = ct - run.words[o + 1]!;
    if (run.words[o]! >= 0 && age >= 0 && age < WORD_SEC) return false;
  }
  return true;
}

/** `prev`: the frame drawn last (above MARK_MAX balls the markings are left out; an empty one is kept while nothing is drawn). */
export function drawCatch(run: CatchRun, ct: number, a: DrawArgs, prev: CatchFrame): CatchFrame {
  'worklet';
  const L = a.L;
  const d = run.drops;

  // Drops before `live` are finished for good.
  while (run.live < run.next) {
    const i = run.live;
    const age = ct - d[i * DROP_STRIDE + D_LAND]!;
    const done = run.res[i] === 1 ? age >= POP_SEC : age >= DROP_SEC;
    if (!done) break;
    run.live = i + 1;
  }

  // Nothing to draw and nothing drawn last frame: keep its empty paths, only the portal's swirl turns on.
  const idle = isIdle(run, ct);
  if (idle && prev.quiet) return { ...prev, ctMs: ct * 1000 };

  const ball = makeBall();
  const dropped = makeBall();
  const ring = Skia.PathBuilder.Make();
  const spark = Skia.PathBuilder.Make();
  const kind = prev.count > MARK_MAX ? -1 : a.kind;
  const thin = a.reduced ? 2 : 1;
  let count = 0;
  let pops = 0;

  for (let i = run.live; i < run.n; i++) {
    const o = i * DROP_STRIDE;
    const dropAt = d[o + D_DROP]!;
    if (dropAt > ct) break;
    const landAt = d[o + D_LAND]!;
    const fall = landAt - dropAt > 0 ? landAt - dropAt : 1;
    const res = run.res[i]!;
    const x = laneX(d[o + D_LANE]!, L.cx, L.fallHalf);
    let r = d[o + D_RADIUS]! * L.ballScale;
    if (r < 5) r = 5;
    const age = ct - landAt;
    const sgn = i % 2 === 0 ? 1 : -1;
    const angle = sgn * ct * (4 + (i % 5)) + i;

    if (res === 1 && age >= 0) {
      // Caught: it sinks on behind the basket's front at the speed it came in, then the ring and sparks on the rim.
      if (age < SINK_SEC) {
        const y = fallY(1 + age / fall, L.portalY, L.rimY);
        addBall(ball, x, y, r, angle, kind, 0);
        count++;
      }
      if (age < POP_SEC && pops < MAX_POPS) {
        pops++;
        const u = age / POP_SEC;
        const e = 1 - (1 - u) * (1 - u);
        const outer = (L.basketHalf * 0.55 + r) * (0.6 + 0.8 * e);
        const thick = 5 * (1 - u) + 0.5;
        const inner = outer - thick;
        const flat = 0.32;
        ring.addOval({
          x: x - outer,
          y: L.rimY - outer * flat,
          width: 2 * outer,
          height: 2 * outer * flat,
        });
        ring.addOval(
          {
            x: x - inner,
            y: L.rimY - inner * flat,
            width: 2 * inner,
            height: 2 * inner * flat,
          },
          true,
        );
        const sparks = Math.floor(SPARKS / thin);
        for (let j = 0; j < sparks; j++) {
          const h1 = hash(i, j);
          const h2 = hash(i + 0.37, j);
          const vx = (h1 - 0.5) * 220;
          const vy = -(120 + 160 * h2);
          const sx = x + vx * age;
          const sy = L.rimY + vy * age + 0.5 * 900 * age * age;
          spark.addCircle(sx, sy, (2.6 + 1.6 * h2) * (1 - u) + 0.4);
        }
      }
      continue;
    }

    if (res === 0 && age >= 0) {
      // Dropped: it falls on past the rim and shrinks away.
      if (age >= DROP_SEC) continue;
      const u = age / DROP_SEC;
      const y = fallY(1 + age / fall, L.portalY, L.rimY);
      addBall(dropped, x, y, r * (1 - u * u), angle, kind, 0);
      count++;
      continue;
    }

    // Still falling (or landed and waiting for its judgment while the catch is paused).
    let u = (ct - dropAt) / fall;
    if (u > 1) u = 1;
    let grow = 1;
    if (ct - dropAt < EMERGE_SEC) {
      const g = (ct - dropAt) / EMERGE_SEC;
      grow = 0.35 + 0.65 * g;
    }
    addBall(ball, x, fallY(u, L.portalY, L.rimY), r * grow, angle, kind, 0);
    count++;
  }

  // The basket dips after a catch.
  let dip = 0;
  if (run.lastCatchAt >= 0) {
    const g = ct - run.lastCatchAt;
    if (g >= 0 && g < DIP_SEC) dip = Math.sin((Math.PI * g) / DIP_SEC);
  }

  // Word slots: pop in, rise, fade (Reduce Motion: no pop, no rise).
  const words: number[] = [];
  for (let w = 0; w < MAX_WORDS; w++) {
    const o = w * WORD_STRIDE;
    const k = run.words[o]!;
    const age = ct - run.words[o + 1]!;
    if (k < 0 || age < 0 || age >= WORD_SEC) {
      words.push(-1, 0, 0, 1, 0);
      continue;
    }
    const u = age / WORD_SEC;
    let scale = a.wordScale;
    if (!a.reduced) {
      if (age < 0.11) scale *= 0.3 + 0.88 * (1 - (1 - age / 0.11) * (1 - age / 0.11));
      else if (age < 0.22) scale *= 1.18 - 0.18 * ((age - 0.11) / 0.11);
    }
    const half = ((a.wordW[k] ?? 0) * a.wordScale) / 2;
    let x = laneX(run.words[o + 2]!, L.cx, L.fallHalf);
    if (x - half < WORD_MARGIN) x = WORD_MARGIN + half;
    if (x + half > 2 * L.cx - WORD_MARGIN) x = 2 * L.cx - WORD_MARGIN - half;
    const rise = a.reduced ? 0 : 22 * (1 - (1 - u) * (1 - u));
    const opacity = u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3;
    words.push(k, x, L.rimY - WORD_LIFT - rise, scale, opacity);
  }

  return {
    ball: detachBall(ball),
    dropped: detachBall(dropped),
    ring: ring.detach(),
    spark: spark.detach(),
    dip,
    ctMs: ct * 1000,
    words,
    count,
    quiet: idle,
  };
}
