/**
 * The play field, seen from behind the character (owner decision 2026-11-16): the character fills the lower middle of the screen with its
 * back to the player, the target sits ahead and smaller, balls fly into the picture. One Skia canvas composed of layers in depth order
 * (layers/): world, ball shadows, balls behind the target, target, hit effects, balls between target and character, the character posed
 * by the rig every frame, the aim guide, balls in front of the character, popup words. Ball positions are computed on the UI thread
 * from the segments the engine produced (docs/architecture.md, "The round, live"); React never re-renders per frame.
 * Juice: each shot batch goes through the hit planner (fx/hitPlan.ts) on the JS thread once: the hit streak in firing order, the fire
 * trail, which hits burst and which get a popup word (throttled), the money digits' pop at the hit's time, and a light shake of the
 * whole canvas on a streak milestone (not with Reduce Motion).
 * Drag left or right anywhere on the field to aim: the finger's position over the target plane is the aim point. The round is started
 * by the play button (features/round/RoundControls.tsx), not by the drag.
 * The portal round (balance.catch.enabled, owner 2026-12-09): no aiming (no drag; the aim guide shows the fixed arc to the middle of the
 * hoop with the spread), the hoop is a portal the scored balls sink into, and when the store's stage becomes 'catch' the court zooms into
 * the hoop while the catch scene (features/catch/CatchScene.tsx) opens out of it, in balance.catch.swooshSec; back the other way when the
 * round ends. Reduce Motion: a crossfade in half the time. Only one scene does per-frame work: the court's layers run on their own
 * frame clock, which stops while the catch scene covers the screen; the catch scene's frame loop runs only while it is on screen.
 * Owner of this file: the "juice" agent (wiring only; each layer has its own owner).
 */
import { LilitaOne_400Regular } from '@expo-google-fonts/lilita-one';
import { Canvas, Group, useFont } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { cancelAnimation, Easing, runOnJS, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, withTiming, type FrameInfo } from 'react-native-reanimated';

import { ballDefOf, limbAnchors, limbRates, muzzleOffsets, spreadDeg, type ShotResult } from '@/engine';
import { balance, useGame } from '@/store/game';
import { onShots } from '@/store/shotBus';
import { pulseMoneyAt } from '@/ui/feedback';

import { CatchScene } from '../catch/CatchScene';
import { courtZoom } from '../catch/swoosh';
import { makeCamera, screenX, screenY, worldZ, type Camera } from './camera';
import { makePlanner, planShot, resetPlanner } from './fx/hitPlan';
import { POP_FONT_SIZE, Popups, type PopRec } from './fx/Popups';
import { useShakeTransform, type ShakeRec } from './fx/shake';
import { AimLayer, MAX_YAW } from './layers/AimLayer';
import { BallGroup, BallShadows, FADE_DELAY_SEC, SEG, useBallFrame, type BallRec } from './layers/Balls';
import { ballColors } from './layers/ballLook';
import { CharacterLayer } from './layers/CharacterLayer';
import { HIT_SEC, HitFx } from './layers/HitFx';
import { TWO_PI, type HitRec, type RoundClock, type Schedule } from './layers/shared';
import { TargetLayer } from './layers/TargetLayer';
import { WorldLayer } from './layers/WorldLayer';
import { useShotSounds } from './useShotSounds';

/** Hits waiting or showing on the UI thread (they are known when fired, about a second before they land). */
const MAX_HITS = 256;
const MAX_POPS = 12;
/**
 * Packed batch layout per shot: [end, r, fadeAt, fire, spin, sink, segmentCount, then segmentCount × SEG numbers]. One flat array crosses
 * to the UI thread per tick.
 */
const HEAD = 7;
/** fadeAt for a ball that never fades early. */
const NO_FADE = 1e9;
const MAX_BALLS = balance.physics.maxBallsInFlight;
/** Balls nearer than this in front of the shot origin are drawn over the character. */
const NEAR_DEPTH = 0.35;
/** The portal round: no aiming, the hoop is a portal, the catch scene follows the shoot. */
const PORTAL = balance.catch.enabled;

/** Which scene is on screen: the court, the catch scene, or the swoosh between them (both drawn). */
type SceneView = 'court' | 'in' | 'catch' | 'out';

export interface PlayFieldProps {
  width: number;
  height: number;
}

export function PlayField({ width, height }: PlayFieldProps) {
  const sportId = useGame((s) => s.state.currentSport);
  const limbs = useGame((s) => s.state.sports[s.state.currentSport].limbs);
  const accuracy = useGame((s) => s.state.sports[s.state.currentSport].upgrades.accuracy);
  const firstBall = useGame((s) => s.state.sports[s.state.currentSport].limbBalls[0] ?? '');
  const roundStartedAt = useGame((s) => s.round?.startedAt ?? 0);
  const roundPhase = useGame((s) => s.round?.targetPhase ?? 0);
  const playing = useGame((s) => s.phase === 'playing');
  const stage = useGame((s) => s.stage);
  const inCatch = PORTAL && playing && stage === 'catch';
  // The basket takes the finger from the end of the shoot on, so a finger already down when the catch starts moves it.
  const catchTouch = PORTAL && playing && stage !== 'shoot';
  // Each limb's shots per second and ball radius, as a string so the selector stays stable between purchases.
  const scheduleKey = useGame((s) => {
    const sport = s.state.sports[s.state.currentSport];
    const def = balance.sports[s.state.currentSport];
    const rates = limbRates(s.state, balance, s.state.currentSport);
    const radii = sport.limbBalls.map((id) => (ballDefOf(balance, s.state.currentSport, id)?.radiusMult ?? 1) * def.ballRadius);
    return `${rates.join(',')}|${radii.join(',')}`;
  });

  const def = balance.sports[sportId];
  const cam = useMemo(() => makeCamera(width, height, def.field.origin.x, def.target.center.x), [width, height, def.field.origin.x, def.target.center.x]);
  const ox = def.field.origin.x;
  const cx = def.target.center.x;
  const dx = cx - ox;
  /** Balls past this depth are drawn before the target (behind the board or the goal line). */
  const farDepth = def.target.kind === 'hoop' ? cx + (def.target.backboard?.dx ?? 0) : cx;

  const ball = ballDefOf(balance, sportId, firstBall) ?? def.balls[0]!;
  const spread = spreadDeg(balance, accuracy, ball);
  const offsets = useMemo(() => muzzleOffsets(limbs, def, balance), [limbs, def]);
  const anchors = useMemo(() => limbAnchors(limbs, def.limb), [limbs, def.limb]);
  // The rig's schedule: when each limb first fires after the round start and how often, as createRound schedules them.
  const schedule = useMemo<Schedule>(() => {
    const [ratesPart, radiiPart] = scheduleKey.split('|');
    const rates = (ratesPart ?? '').split(',').map(Number);
    const radii = (radiiPart ?? '').split(',').map(Number);
    const n = Math.max(1, rates.length);
    const period = rates.map((r) => (r > 0 && Number.isFinite(r) ? 1 / r : Number.POSITIVE_INFINITY));
    const first = period.map((p, i) => (Number.isFinite(p) ? (i * p) / n : Number.POSITIVE_INFINITY));
    return { period, first, radii };
  }, [scheduleKey]);

  // Shared values the UI thread reads every frame. The court's clock (ms) ticks only while the court is on screen: every court layer
  // reads it, so none of them does per-frame work while the catch scene covers the court. It adds up the frame steps instead of reading
  // the time since the loop started: stopping the loop for a catch resets that, and the swirl and the hole would jump back.
  const clock = useSharedValue(0);
  const onCourtFrame = useCallback(
    (info: FrameInfo) => {
      'worklet';
      clock.value += info.timeSincePreviousFrame ?? 0;
    },
    [clock],
  );
  const courtLoop = useFrameCallback(onCourtFrame, true);
  const reduced = useReducedMotion();
  const [view, setView] = useState<SceneView>('court');
  const swoosh = useSharedValue(0);
  const font = useFont(LilitaOne_400Regular, POP_FONT_SIZE);
  const fontRef = useRef(font);
  fontRef.current = font;
  const planner = useRef(makePlanner());
  const pops = useSharedValue<PopRec[]>([]);
  const shake = useSharedValue<ShakeRec>({ atMs: 0, amp: 0 });
  const balls = useSharedValue<BallRec[]>([]);
  const hits = useSharedValue<HitRec[]>([]);
  const aim = useSharedValue(0);
  const spreadSV = useSharedValue(spread);
  const phase = useSharedValue(0);
  const offsetsSV = useSharedValue<number[]>(offsets);
  const scheduleSV = useSharedValue<Schedule>(schedule);
  const roundSV = useSharedValue<RoundClock>({ startMs: 0, playing: false });

  useEffect(() => {
    spreadSV.value = spread;
  }, [spread, spreadSV]);
  useEffect(() => {
    offsetsSV.value = offsets;
  }, [offsets, offsetsSV]);
  useEffect(() => {
    scheduleSV.value = schedule;
  }, [schedule, scheduleSV]);
  useEffect(() => {
    // In the portal round the character stops shooting when the shoot ends.
    roundSV.value = { startMs: roundStartedAt, playing: playing && (!PORTAL || stage === 'shoot') };
  }, [roundStartedAt, playing, stage, roundSV]);

  // The swoosh: into the catch when the store's stage becomes 'catch', back when the catch is over (the round's result, a reset).
  useEffect(() => {
    if (!PORTAL) return;
    const full = balance.catch.swooshSec * 1000;
    const duration = reduced ? full / 2 : full;
    if (inCatch) {
      setView('in');
      swoosh.value = withTiming(1, { duration, easing: reduced ? Easing.linear : Easing.in(Easing.quad) }, (done) => {
        if (done) runOnJS(setView)('catch');
      });
      return;
    }
    if (swoosh.value === 0) {
      // Left before the swoosh in had moved (a reset at once): the court is back, nothing to animate. The queued swoosh in is cancelled
      // so its end callback cannot switch the view to the catch after the round.
      cancelAnimation(swoosh);
      swoosh.value = 0;
      setView('court');
      return;
    }
    setView('out');
    swoosh.value = withTiming(0, { duration, easing: reduced ? Easing.linear : Easing.out(Easing.quad) }, (done) => {
      if (done) runOnJS(setView)('court');
    });
  }, [inCatch, reduced, swoosh]);
  // The court stops its frame clock while the catch scene covers it, and the balls left behind (misses still bouncing) are gone.
  useEffect(() => {
    courtLoop.setActive(view !== 'catch');
    if (view !== 'catch') return;
    const clear = <T,>(list: T[]) => {
      'worklet';
      list.length = 0;
      return list;
    };
    balls.modify(clear);
    hits.modify(clear);
    pops.modify(clear);
  }, [view, courtLoop, balls, hits, pops]);
  useEffect(() => {
    resetPlanner(planner.current);
  }, [roundStartedAt]);
  // When the round ends the result takes the screen: words for balls still in the air would land on top of it, so they are dropped.
  useEffect(() => {
    if (playing) return;
    pops.modify((list) => {
      'worklet';
      list.length = 0;
      return list;
    });
  }, [playing, pops]);
  useEffect(() => {
    phase.value = roundPhase;
    if (!playing) return;
    balls.modify((list) => {
      'worklet';
      list.length = 0;
      return list;
    });
  }, [roundStartedAt, roundPhase, playing, phase, balls]);

  useShotSounds();

  // New shots arrive in batches once per store tick; they are appended on the UI thread and ended balls are dropped there.
  useEffect(() => {
    return onShots((batch: readonly ShotResult[]) => {
      const startMs = useGame.getState().round?.startedAt ?? Date.now();
      let size = 0;
      for (const s of batch) size += HEAD + s.segments.length * SEG;
      const packed: number[] = new Array(size);
      let o = 0;
      // Hits: when and where, for the swish, the burst, the popup word and the money counter's pop; the planner decides which get what.
      const m = def.target.motion;
      const kind = def.target.kind;
      const roundPhase = useGame.getState().round?.targetPhase ?? 0;
      const newHits: HitRec[] = [];
      const newPops: PopRec[] = [];
      let newShake: ShakeRec | null = null;
      const f = fontRef.current;
      for (const s of batch) {
        const atMs = startMs + s.eventSec * 1000;
        const plan = planShot(planner.current, s, kind, atMs);
        const n = s.segments.length;
        // A missed ball shrinks away soon after it first touches the floor.
        let fadeAt = NO_FADE;
        if (!s.hit) {
          for (let k = 1; k < n; k++) {
            const g = s.segments[k]!;
            if (g.y <= s.radius + 0.01) {
              fadeAt = g.t0 + FADE_DELAY_SEC;
              break;
            }
          }
        }
        packed[o++] = s.endSec;
        packed[o++] = s.radius;
        packed[o++] = fadeAt;
        packed[o++] = plan.fire ? 1 : 0;
        packed[o++] = (Math.random() < 0.5 ? -1 : 1) * (5 + 6 * Math.random());
        // Portal round: a scored ball goes into the portal where it crossed the sensor (the start of the segment after the hit).
        packed[o++] = s.hit && PORTAL && n > 0 ? s.segments[n - 1]!.t0 : NO_FADE;
        packed[o++] = n;
        for (const g of s.segments) {
          packed[o++] = g.t0;
          packed[o++] = g.t1;
          packed[o++] = g.x;
          packed[o++] = g.y;
          packed[o++] = g.z;
          packed[o++] = g.vx;
          packed[o++] = g.vy;
          packed[o++] = g.vz;
          packed[o++] = g.gy;
        }
        if (!s.hit) continue;
        const z = m.periodSec > 0 ? m.amplitude * Math.sin((TWO_PI * s.eventSec) / m.periodSec + roundPhase) : m.amplitude * Math.sin(roundPhase);
        // The segment after the hit starts where the ball crossed the sensor.
        const cross = s.segments[n - 1]!;
        newHits.push({ atMs, z, bx: cross.x, by: cross.y, bz: cross.z, streak: plan.streak, clean: plan.clean, fx: plan.fx });
        pulseMoneyAt(atMs);
        if (plan.word) {
          const w = f ? f.getTextWidth(plan.word) : plan.word.length * 0.62 * POP_FONT_SIZE;
          newPops.push({ atMs, text: plan.word, w, big: plan.big, z });
        }
        if (plan.shake > 0 && !reduced) newShake = { atMs, amp: plan.shake };
      }
      if (newShake) shake.value = newShake;
      if (newPops.length > 0) {
        pops.modify((list) => {
          'worklet';
          const now = Date.now();
          let w = 0;
          for (let i = 0; i < list.length; i++) {
            const p = list[i]!;
            if (now - p.atMs < 2000) list[w++] = p;
          }
          list.length = w;
          for (let i = 0; i < newPops.length; i++) list.push(newPops[i]!);
          if (list.length > MAX_POPS) list.splice(0, list.length - MAX_POPS);
          return list;
        });
      }
      if (newHits.length > 0) {
        hits.modify((list) => {
          'worklet';
          const now = Date.now();
          let w = 0;
          for (let i = 0; i < list.length; i++) {
            const h = list[i]!;
            if (now - h.atMs < HIT_SEC * 1000) list[w++] = h;
          }
          list.length = w;
          for (let i = 0; i < newHits.length; i++) list.push(newHits[i]!);
          if (list.length > MAX_HITS) list.splice(0, list.length - MAX_HITS);
          return list;
        });
      }
      const count = batch.length;
      balls.modify((list) => {
        'worklet';
        const now = Date.now();
        let w = 0;
        for (let i = 0; i < list.length; i++) {
          const b = list[i]!;
          if ((now - b.startMs) / 1000 < b.end) list[w++] = b;
        }
        list.length = w;
        let p = 0;
        for (let i = 0; i < count; i++) {
          const end = packed[p]!;
          const r = packed[p + 1]!;
          const fadeAt = packed[p + 2]!;
          const fire = packed[p + 3]!;
          const spin = packed[p + 4]!;
          const sink = packed[p + 5]!;
          const n = packed[p + 6]!;
          const seg = packed.slice(p + HEAD, p + HEAD + n * SEG);
          list.push({ startMs, seg, end, r, fadeAt, fire, spin, sink });
          p += HEAD + n * SEG;
        }
        if (list.length > MAX_BALLS) list.splice(0, list.length - MAX_BALLS);
        return list;
      });
    });
  }, [balls, hits, pops, shake, def, reduced]);

  const kind = useMemo(() => ballColors(sportId).kind, [sportId]);
  const ballFrame = useBallFrame({ clock, balls, cam, farDepth, nearDepth: ox + NEAR_DEPTH, kind });
  const shakeTransform = useShakeTransform(clock, shake, width, height, reduced);
  // The court zooms into the hoop during the swoosh (catch/swoosh.ts). Reduce Motion: no zoom.
  const pivotX = screenX(cam, cx, 0);
  const pivotY = screenY(cam, cx, def.target.center.y, 0);
  const zoomTransform = useDerivedValue(() => {
    const s = reduced ? 1 : courtZoom(swoosh.value);
    return [{ translateX: pivotX }, { translateY: pivotY }, { scale: s }, { translateX: -pivotX }, { translateY: -pivotY }];
  });

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .onBegin((e) => {
          const yaw = yawFromScreenX(cam, cx, dx, e.x);
          aim.value = yaw;
          runOnJS(setAimFromGesture)(yaw);
        })
        .onUpdate((e) => {
          const yaw = yawFromScreenX(cam, cx, dx, e.x);
          aim.value = yaw;
          runOnJS(setAimFromGesture)(yaw);
        }),
    [cam, cx, dx, aim],
  );

  const scene = { def, sportId, cam, width, height, clock };
  const field = (
    <View style={[styles.root, { width, height }]}>
      <Canvas style={{ width, height }}>
        <Group transform={zoomTransform}>
          <Group transform={shakeTransform}>
            <WorldLayer {...scene} />
            <BallShadows frame={ballFrame} />
            <BallGroup frame={ballFrame} depth="far" sportId={sportId} />
            <TargetLayer {...scene} phase={phase} hits={hits} />
            <HitFx def={def} sportId={sportId} cam={cam} clock={clock} hits={hits} reduced={reduced} />
            <BallGroup frame={ballFrame} depth="mid" sportId={sportId} />
            <CharacterLayer {...scene} anchors={anchors} aim={aim} round={roundSV} schedule={scheduleSV} offsets={offsetsSV} />
            <AimLayer def={def} cam={cam} ball={ball} aim={aim} spread={spreadSV} clock={clock} />
            <BallGroup frame={ballFrame} depth="near" sportId={sportId} />
            <Popups font={font} pops={pops} clock={clock} cam={cam} def={def} width={width} reduced={reduced} />
          </Group>
        </Group>
      </Canvas>
      {PORTAL ? (
        <CatchScene
          width={width}
          height={height}
          sportId={sportId}
          swoosh={swoosh}
          pivotX={pivotX}
          pivotY={pivotY}
          reduced={reduced}
          active={view !== 'court'}
          interactive={catchTouch}
        />
      ) : null}
    </View>
  );
  // The portal round has no aiming: no drag on the court.
  return PORTAL ? field : <GestureDetector gesture={pan}>{field}</GestureDetector>;
}

/** The finger's screen x, read at the target's depth, is the aim point; the yaw follows from it. */
function yawFromScreenX(cam: Camera, cx: number, dx: number, sx: number): number {
  'worklet';
  const z = worldZ(cam, cx, sx);
  const yaw = Math.atan2(z, dx);
  return yaw > MAX_YAW ? MAX_YAW : yaw < -MAX_YAW ? -MAX_YAW : yaw;
}

function setAimFromGesture(yaw: number): void {
  useGame.getState().actions.setAim(yaw);
}

const styles = StyleSheet.create({
  root: { overflow: 'hidden' },
});
