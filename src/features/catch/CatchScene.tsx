/**
 * The catch scene of the portal round (docs/game-design.md "Round flow", "The catch basket", "Combos"; docs/design-rules.md section 9.1).
 * Its own Skia canvas over the court: the green room, the portal's wide ring at the top, the balls that scored falling out of it at their
 * lane, the catch basket at the bottom following the finger sideways, the combo count on the basket's front and the popup words.
 *
 * How it stays cheap with hundreds of balls (owner 2026-12-09: no frame drops on the iPhone in Expo Go):
 * - React renders this scene a few times per round (the catch starting and ending), never per frame.
 * - When the catch starts the plan is read once, packed into one flat number array with preallocated result arrays (run.ts) and moved to
 *   the UI thread in one shared value. Positions are a pure function of the catch time (drawCatch.ts).
 * - One frame callback, active only while this scene is on screen (`active`), does all per-frame work on the UI thread: the catch time
 *   from the store's catch clock (frozen while paused: nothing moves, nothing is judged), the judgments (judgeDue with the engine's
 *   isCaught against the basket lane, which the pan gesture writes on the UI thread), and the paths. All judgments of a frame go to the
 *   store in one runOnJS(reportCatch) call; none when nothing new was judged.
 * - Sounds (on the JS side of that call, through the audio service's rate limits): the swish for a catch, the floor for a drop, the
 *   crowd at a combo step. The store ticks the haptic on catches; nothing more per ball.
 * The swoosh in and out (scale from the hoop's spot, fade) is driven by the play field's `swoosh` value on this scene's view.
 */
import { LilitaOne_400Regular } from '@expo-google-fonts/lilita-one';
import { Canvas, Circle, Group, LinearGradient, Path, Skia, Text, useFont, vec } from '@shopify/react-native-skia';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  cancelAnimation,
  Easing,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { strings } from '@/content/strings';
import { services } from '@/services';
import { balance, useGame, type CatchClock } from '@/store/game';
import { HandGlyph, OutlinedText, colors, motion } from '@/ui';

import { fx } from '../play/fx/palette';
import { hoop as H } from '../play/layers/court/worldPalette';
import { BallPaint, ballColors } from '../play/layers/ballLook';
import { BasketBack, BasketFront, buildBasket, buildWorld, CatchBackdrop, PortalRimBack, PortalRimFront } from './CatchWorld';
import { DIP_PT, drawCatch, emptyFrame, type CatchFrame, type DrawArgs } from './drawCatch';
import { catchLayout, laneFromX, laneX } from './fall';
import { PortalSwirl } from './PortalSwirl';
import { judgeDue, makeRun, MAX_WORDS, type CatchRun } from './run';
import { coverRadius, irisRadius, sceneScale } from './swoosh';

/** The popup words' font size; slots draw it at WORD_SCALE. */
const WORD_FONT = 44;
const WORD_SCALE = 0.78;
/** The count on the basket's front. */
const COUNT_FONT = 30;
/** The portal opening starts at about the hoop's rim size on screen (points), and its rim is this wide. */
const IRIS_FROM = 30;
const IRIS_RIM = 12;
/** How far the hint's hand travels each way. */
const HINT_SWING = 34;
/** The basket's catch rule: the same half width the store pays by. */
const HALF = balance.catch.basketHalfWidth;
/** The combo steps' `from` values, and the popup word of each step (none for the first, ×1). */
const STEPS = balance.catch.combo.map((s) => s.from);
const STEP_WORDS = balance.catch.combo.map((s, i) => (i === 0 ? '' : strings.catch.comboStep(s.mult)));

/** The player has touched a catch since the app started: the "DRAG TO CATCH" hint shows on every catch until then (lead 2026-12-09). */
let touchedSinceLaunch = false;

/**
 * The catch's judgments arrive here once per frame at most (JS thread): the store pays them, then the sounds play. A catch plays the
 * swish, a drop the floor bounce, a combo reaching a step the crowd; the audio service thins repeats.
 */
function reportJudged(pairs: number[]): void {
  const before = useGame.getState().combo;
  useGame.getState().actions.reportCatch(pairs);
  let combo = before;
  let caught = false;
  let dropped = false;
  let step = false;
  for (let i = 0; i + 1 < pairs.length; i += 2) {
    if (pairs[i + 1] === 1) {
      caught = true;
      combo++;
      for (let k = 1; k < STEPS.length; k++) if (STEPS[k] === combo) step = true;
    } else {
      dropped = true;
      combo = 0;
    }
  }
  const audio = services.audio;
  if (caught) audio.play('hit');
  if (dropped) audio.play('floor');
  if (step) audio.play('cheer');
}

export interface CatchSceneProps {
  width: number;
  height: number;
  sportId: string;
  /** 0 = the court, 1 = this scene; the play field animates it. */
  swoosh: SharedValue<number>;
  /** Where the hoop is on screen: the scene grows out of it and shrinks back into it. */
  pivotX: number;
  pivotY: number;
  reduced: boolean;
  /** The scene is on screen (swooshing or shown): its frame loop runs only then. */
  active: boolean;
  /** The catch is running: the basket takes the finger. */
  interactive: boolean;
}

export function CatchScene({ width, height, sportId, swoosh, pivotX, pivotY, reduced, active, interactive }: CatchSceneProps) {
  const insets = useSafeAreaInsets();
  const ballRadius = balance.sports[sportId as keyof typeof balance.sports]?.ballRadius ?? 0.1;
  const L = useMemo(
    () => catchLayout(width, height, insets.top, insets.bottom, HALF, ballRadius),
    [width, height, insets.top, insets.bottom, ballRadius],
  );
  const world = useMemo(() => buildWorld(width, height, L), [width, height, L]);
  const basketPaths = useMemo(() => buildBasket(L), [L]);
  const look = useMemo(() => ballColors(sportId), [sportId]);
  const wordFont = useFont(LilitaOne_400Regular, WORD_FONT);
  const countFont = useFont(LilitaOne_400Regular, COUNT_FONT);
  const wordW = useMemo(() => STEP_WORDS.map((w) => (w && wordFont ? wordFont.getTextWidth(w) : w.length * 0.62 * WORD_FONT)), [wordFont]);
  const digitW = useMemo(() => {
    const out: number[] = [];
    for (let d = 0; d < 10; d++) out.push(countFont ? countFont.getTextWidth(String(d)) : 0.6 * COUNT_FONT);
    return out;
  }, [countFont]);
  const [hint, setHint] = useState(false);
  // The hint goes after the first touch has faded it (its hand loops, so it must not stay mounted unseen).
  const hideHint = useCallback(() => {
    touchedSinceLaunch = true;
    setTimeout(() => setHint(false), motion.panelIn);
  }, []);

  // UI-thread state: the run (plan and judgments), the store's catch clock, the basket's lane, the combo for the count.
  const run = useSharedValue<CatchRun | null>(null);
  const clockSV = useSharedValue<CatchClock>({ startMs: 0, pausedAt: 0 });
  const judging = useSharedValue(false);
  const basket = useSharedValue(0);
  const combo = useSharedValue(0);
  const touched = useSharedValue(0);
  /** A finger is on the scene (it may have come down in the portal stage, before the catch started). */
  const down = useSharedValue(0);
  const firstFrame = useMemo(emptyFrame, []);
  const frame = useSharedValue<CatchFrame>(firstFrame);
  const args = useMemo<DrawArgs>(() => ({ L, kind: look.kind, wordW, wordScale: WORD_SCALE, reduced }), [L, look.kind, wordW, reduced]);

  // The catch starts: read the plan once and hand it to the UI thread. The clock follows the store (a pause moves startMs on resume).
  useEffect(() => {
    const begin = (s: ReturnType<typeof useGame.getState>) => {
      if (!s.catchPlan) return;
      run.value = makeRun(s.catchPlan);
      clockSV.value = { ...s.catchClock };
      frame.value = emptyFrame();
      // The basket starts in the middle, unless a finger already holds it.
      const held = down.value === 1;
      if (!held) basket.value = 0;
      combo.value = 0;
      touched.value = held ? 1 : 0;
      judging.value = true;
      if (held) touchedSinceLaunch = true;
      setHint(!touchedSinceLaunch);
    };
    const now = useGame.getState();
    if (now.stage === 'catch' && now.phase === 'playing') begin(now);
    return useGame.subscribe((s, prev) => {
      if (s.catchPlan !== prev.catchPlan && s.catchPlan && s.stage === 'catch') begin(s);
      else if (s.catchClock !== prev.catchClock) clockSV.value = { ...s.catchClock };
      if (prev.stage === 'catch' && s.stage !== 'catch') {
        judging.value = false;
        setHint(false);
      }
    });
  }, [run, clockSV, frame, down, basket, combo, touched, judging]);

  const onFrame = useCallback(() => {
    'worklet';
    const r = run.value;
    if (r === null) return;
    const c = clockSV.value;
    const nowMs = c.pausedAt !== 0 ? c.pausedAt : Date.now();
    const ct = (nowMs - c.startMs) / 1000;
    // Paused (or no time passed): the same frame as before.
    if (ct === r.lastCt) return;
    r.lastCt = ct;
    if (c.pausedAt === 0 && judging.value) {
      const pairs = judgeDue(r, ct, basket.value, HALF, STEPS);
      if (pairs !== null) runOnJS(reportJudged)(pairs);
    }
    if (combo.value !== r.combo) combo.value = r.combo;
    frame.value = drawCatch(r, ct, args, frame.value);
  }, [run, clockSV, judging, basket, combo, frame, args]);
  const loop = useFrameCallback(onFrame, false);
  useEffect(() => {
    loop.setActive(active);
  }, [active, loop]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .minDistance(0)
        .enabled(interactive)
        .onBegin((e) => {
          basket.value = laneFromX(e.x, L.cx, L.fallHalf);
          down.value = 1;
          if (touched.value === 0) {
            touched.value = 1;
            runOnJS(hideHint)();
          }
        })
        .onUpdate((e) => {
          basket.value = laneFromX(e.x, L.cx, L.fallHalf);
        })
        .onFinalize(() => {
          down.value = 0;
        }),
    [interactive, basket, touched, down, hideHint, L],
  );

  // Drawing inputs, each a slice of the frame.
  const ballInk = useDerivedValue(() => frame.value.ball.ink);
  const ballShade = useDerivedValue(() => frame.value.ball.shade);
  const ballBody = useDerivedValue(() => frame.value.ball.body);
  const ballLight = useDerivedValue(() => frame.value.ball.light);
  const ballSpec = useDerivedValue(() => frame.value.ball.spec);
  const ballSeam = useDerivedValue(() => frame.value.ball.seam);
  const ballPatch = useDerivedValue(() => frame.value.ball.patch);
  const dropInk = useDerivedValue(() => frame.value.dropped.ink);
  const dropShade = useDerivedValue(() => frame.value.dropped.shade);
  const dropBody = useDerivedValue(() => frame.value.dropped.body);
  const dropLight = useDerivedValue(() => frame.value.dropped.light);
  const dropSpec = useDerivedValue(() => frame.value.dropped.spec);
  const dropSeam = useDerivedValue(() => frame.value.dropped.seam);
  const dropPatch = useDerivedValue(() => frame.value.dropped.patch);
  const ring = useDerivedValue(() => frame.value.ring);
  const spark = useDerivedValue(() => frame.value.spark);
  const swirlClock = useDerivedValue(() => frame.value.ctMs);
  const basketT = useDerivedValue(() => [{ translateX: laneX(basket.value, L.cx, L.fallHalf) }, { translateY: frame.value.dip * DIP_PT }]);
  const countText = useDerivedValue(() => (combo.value > 0 ? String(combo.value) : ''));
  const countX = useDerivedValue(() => {
    const s = combo.value > 0 ? String(combo.value) : '';
    let w = 0;
    for (let i = 0; i < s.length; i++) w += digitW[s.charCodeAt(i) - 48] ?? 0;
    return -w / 2;
  });

  // The swoosh: the scene grows out of the hoop's spot and shows through a round opening, the portal, that widens from the rim's size
  // until it covers the screen; an orange rim runs around the opening (swoosh.ts). Reduce Motion: a crossfade only.
  const cover = coverRadius(pivotX, pivotY, width, height);
  const sceneStyle = useAnimatedStyle(() => {
    const k = swoosh.value;
    if (reduced)
      return {
        opacity: k,
        transform: [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }],
      };
    const s = sceneScale(k);
    return {
      opacity: k < 0.08 ? k / 0.08 : 1,
      transform: [{ translateX: (1 - s) * (pivotX - width / 2) }, { translateY: (1 - s) * (pivotY - height / 2) }, { scale: s }],
    };
  });
  // In scene points (the view is scaled by sceneScale about the pivot, so the pivot stays put).
  const irisR = useDerivedValue(() => (reduced ? cover * 2 : irisRadius(swoosh.value, IRIS_FROM, cover) / sceneScale(swoosh.value)));
  const iris = useDerivedValue(() => {
    const r = irisR.value;
    return Skia.RRectXY(Skia.XYWHRect(pivotX - r, pivotY - r, 2 * r, 2 * r), r, r);
  });
  const irisRimW = useDerivedValue(() => IRIS_RIM / sceneScale(swoosh.value));
  const irisInkW = useDerivedValue(() => (IRIS_RIM + 6) / sceneScale(swoosh.value));
  const hintStyle = useAnimatedStyle(() => ({
    opacity: withTiming(touched.value > 0 ? 0 : 1, {
      duration: motion.panelIn,
    }),
  }));

  const words = [];
  for (let i = 0; i < MAX_WORDS; i++) words.push(<WordSlot key={i} index={i} frame={frame} font={wordFont} wordW={wordW} />);

  // The gesture's view stays full screen and untransformed: a finger held down during the swoosh (when the scene is still small around
  // the hoop) must still be found when the catch starts. Only the inner view scales and fades.
  return (
    <GestureDetector gesture={pan}>
      <View style={StyleSheet.absoluteFill} pointerEvents={interactive ? 'auto' : 'none'} collapsable={false}>
        <Animated.View style={[StyleSheet.absoluteFill, sceneStyle]} pointerEvents="none">
          <Canvas style={{ width, height }}>
            <Group clip={iris}>
              <CatchBackdrop width={width} height={height} L={L} p={world} />
              <PortalRimBack p={world} />
              <PortalSwirl cx={L.cx} cy={L.portalY} rx={L.portalRx - 4} ry={L.portalRy - 2} clock={swirlClock} />
              <Group transform={basketT}>
                <BasketBack b={basketPaths} />
              </Group>
              <BallPaint
                ink={ballInk}
                shade={ballShade}
                body={ballBody}
                light={ballLight}
                spec={ballSpec}
                seam={ballSeam}
                patch={ballPatch}
                look={look}
              />
              <Group transform={basketT}>
                <BasketFront b={basketPaths} />
                {countFont ? (
                  <>
                    <Text
                      text={countText}
                      font={countFont}
                      x={countX}
                      y={basketPaths.numberY}
                      color={colors.ink}
                      style="stroke"
                      strokeWidth={6}
                      strokeJoin="round"
                    />
                    <Text text={countText} font={countFont} x={countX} y={basketPaths.numberY} color={colors.paper} />
                  </>
                ) : null}
              </Group>
              {/* A dropped ball falls past the basket's rim, in front of it. */}
              <BallPaint
                ink={dropInk}
                shade={dropShade}
                body={dropBody}
                light={dropLight}
                spec={dropSpec}
                seam={dropSeam}
                patch={dropPatch}
                look={look}
                opacity={0.6}
              />
              <PortalRimFront p={world} />
              <Path path={ring} color={fx.spark} opacity={0.9} />
              <Path path={spark} color={fx.gold} />
              {words}
            </Group>
            <Circle cx={pivotX} cy={pivotY} r={irisR} color={colors.ink} style="stroke" strokeWidth={irisInkW} />
            <Circle cx={pivotX} cy={pivotY} r={irisR} color={H.rim} style="stroke" strokeWidth={irisRimW} />
          </Canvas>
          {hint ? (
            <Animated.View
              style={[styles.hint, { top: L.rimY - 150 }, hintStyle]}
              pointerEvents="none"
              accessible
              accessibilityLabel={strings.catch.dragToCatch}
            >
              <HandHint reduced={reduced} />
              <OutlinedText size={24} color={colors.paper} stroke={3} decorative>
                {strings.catch.dragToCatch}
              </OutlinedText>
            </Animated.View>
          ) : null}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

/** A popup word slot ("COMBO ×1.5"): Lilita with a thick ink outline and a warm gradient, like the court's popup words. */
function WordSlot({
  index,
  frame,
  font,
  wordW,
}: {
  index: number;
  frame: SharedValue<CatchFrame>;
  font: ReturnType<typeof useFont>;
  wordW: number[];
}) {
  const base = index * 5;
  const text = useDerivedValue(() => {
    const k = frame.value.words[base]!;
    return k >= 0 ? (STEP_WORDS[k] ?? '') : '';
  });
  const left = useDerivedValue(() => {
    const k = frame.value.words[base]!;
    return frame.value.words[base + 1]! - (k >= 0 ? (wordW[k] ?? 0) / 2 : 0);
  });
  const y = useDerivedValue(() => frame.value.words[base + 2]! + 0.36 * WORD_FONT);
  const opacity = useDerivedValue(() => frame.value.words[base + 4]!);
  const transform = useDerivedValue(() => {
    const w = frame.value.words;
    const x = w[base + 1]!;
    const yy = w[base + 2]!;
    return [{ translateX: x }, { translateY: yy }, { scale: w[base + 3]! }, { translateX: -x }, { translateY: -yy }];
  });
  const gStart = useDerivedValue(() => vec(0, frame.value.words[base + 2]! - 0.4 * WORD_FONT));
  const gEnd = useDerivedValue(() => vec(0, frame.value.words[base + 2]! + 0.4 * WORD_FONT));
  if (!font) return null;
  return (
    <Group transform={transform} opacity={opacity}>
      <Text text={text} font={font} x={left} y={y} color={colors.ink} style="stroke" strokeWidth={9} strokeJoin="round" />
      <Text text={text} font={font} x={left} y={y}>
        <LinearGradient start={gStart} end={gEnd} colors={[fx.cream, fx.spark, fx.gold]} />
      </Text>
    </Group>
  );
}

/** The hand sliding left and right over the basket, like the old "DRAG TO AIM" hint. Reduce Motion holds it still. */
function HandHint({ reduced }: { reduced: boolean }) {
  const x = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    const ease = Easing.inOut(Easing.sin);
    x.value = withRepeat(
      withSequence(
        withTiming(-HINT_SWING, { duration: motion.hint / 2, easing: ease }),
        withTiming(HINT_SWING, { duration: motion.hint, easing: ease }),
        withTiming(0, { duration: motion.hint / 2, easing: ease }),
      ),
      -1,
    );
    return () => cancelAnimation(x);
  }, [reduced, x]);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { rotate: `${x.value * 0.25}deg` }],
  }));
  return (
    <Animated.View style={style}>
      <HandGlyph size={56} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  hint: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 2,
  },
});
