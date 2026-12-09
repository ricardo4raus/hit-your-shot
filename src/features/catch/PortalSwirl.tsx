/**
 * The portal's swirl (docs/design-rules.md section 9.1): a disc of deep green with three spiral arms in two lighter tones and a warm core,
 * turning slowly. Drawn inside the hoop's ring on the court and inside the wide ring at the top of the catch scene.
 * The arms are built once as fills in a unit circle (no strokes, so the flattening scale cannot distort a line width); per frame only the
 * group transform (the turn) and the core's opacity change.
 */
import { Circle, Group, Path, RadialGradient, Skia, vec, type SkPath } from '@shopify/react-native-skia';
import { useMemo } from 'react';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';

import { portal } from './palette';

const ARMS = 3;
/** How far each arm winds, radians, and how many points describe it. */
const WIND = 1.7 * Math.PI;
const STEPS = 28;
/** Radians per second of the swirl's turn. */
export const SWIRL_SPEED = 1.1;

interface SwirlPaths {
  arms: SkPath;
  armsLight: SkPath;
}

/** A tapered spiral arm from near the center to the rim, as a closed fill in the unit circle. */
function addArm(b: ReturnType<typeof Skia.PathBuilder.Make>, start: number, width: number): void {
  const outer: { x: number; y: number }[] = [];
  const inner: { x: number; y: number }[] = [];
  for (let i = 0; i <= STEPS; i++) {
    const u = i / STEPS;
    const a = start + WIND * u;
    const r = 0.1 + 0.88 * u;
    const w = width * Math.sin(Math.PI * Math.min(1, u * 1.15)) + 0.01;
    outer.push({ x: Math.cos(a) * (r + w), y: Math.sin(a) * (r + w) });
    inner.push({
      x: Math.cos(a) * Math.max(0, r - w),
      y: Math.sin(a) * Math.max(0, r - w),
    });
  }
  b.moveTo(outer[0]!.x, outer[0]!.y);
  for (let i = 1; i < outer.length; i++) b.lineTo(outer[i]!.x, outer[i]!.y);
  for (let i = inner.length - 1; i >= 0; i--) b.lineTo(inner[i]!.x, inner[i]!.y);
  b.close();
}

function buildSwirl(): SwirlPaths {
  const arms = Skia.PathBuilder.Make();
  const armsLight = Skia.PathBuilder.Make();
  for (let k = 0; k < ARMS; k++) {
    const start = (k * 2 * Math.PI) / ARMS;
    addArm(arms, start, 0.13);
    // The lit edge of each arm: a thinner arm a little ahead of it, toward the key light's side of the turn.
    addArm(armsLight, start + 0.22, 0.05);
  }
  return { arms: arms.detach(), armsLight: armsLight.detach() };
}

export interface PortalSwirlProps {
  /** Center and radii of the ring's opening on screen (points). */
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  /** A clock in ms; the swirl turns with it. */
  clock: SharedValue<number>;
  /** 0..1 extra brightness of the core (a hit going in). */
  glow?: SharedValue<number>;
}

export function PortalSwirl({ cx, cy, rx, ry, clock, glow }: PortalSwirlProps) {
  const paths = useMemo(buildSwirl, []);
  const transform = useDerivedValue(() => [
    { translateX: cx },
    { translateY: cy },
    { scaleX: rx },
    { scaleY: ry },
    { rotate: (clock.value / 1000) * SWIRL_SPEED },
  ]);
  const coreOpacity = useDerivedValue(() => 0.55 + 0.45 * (glow ? glow.value : 0));
  if (!(rx > 0.5) || !(ry > 0.2)) return null;
  return (
    <Group transform={transform}>
      <Circle cx={0} cy={0} r={1}>
        <RadialGradient c={vec(0, 0)} r={1} colors={[portal.mid, portal.mid, portal.deep]} positions={[0, 0.35, 1]} />
      </Circle>
      <Path path={paths.arms} color={portal.arm} />
      <Path path={paths.armsLight} color={portal.armLight} opacity={0.85} />
      <Circle cx={0} cy={0} r={0.34} opacity={coreOpacity}>
        <RadialGradient c={vec(0, 0)} r={0.34} colors={[portal.core, `${portal.glow}AA`, `${portal.glow}00`]} positions={[0, 0.45, 1]} />
      </Circle>
    </Group>
  );
}
