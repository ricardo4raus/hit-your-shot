/**
 * The catch scene's still parts (docs/design-rules.md section 9.1), built once per screen size: the "other dimension", a deep green room
 * lit only by the portal (padded wall panels, a warm cone of light from the ring, a dark vignette), the court's key and three-point arc
 * hanging crooked on the back wall (the screen's odd choice), a strip of the court's wood for the floor, the portal's wide ring seen from
 * below in two halves (the balls come out between them), and the catch basket: a chunky ball bin in jersey red with a cream rim band,
 * built around x = 0 and moved sideways by one group transform.
 * No per-frame work here beyond replaying paths; the caller passes the few animated values.
 */
import { Group, LinearGradient, Path, RadialGradient, Rect, Skia, vec, type SkPath } from '@shopify/react-native-skia';

import { border, colors } from '@/ui/theme';

import { hoop as H } from '../play/layers/court/worldPalette';
import { BASKET_H, type CatchLayout } from './fall';
import { dimension as D } from './palette';

type Builder = ReturnType<typeof Skia.PathBuilder.Make>;

/** The crooked court lines on the back wall: rotation in degrees and line width. */
const LINES_TILT = -8;
const LINES_W = 6;

export interface WorldPaths {
  panels: SkPath;
  panelLight: SkPath;
  panelDark: SkPath;
  lines: SkPath;
  cone: SkPath;
  floor: SkPath;
  planks: SkPath;
  floorEdge: SkPath;
  rimBack: SkPath;
  rimFront: SkPath;
  rimLight: SkPath;
}

function arc(b: Builder, cx: number, cy: number, rx: number, ry: number, from: number, to: number, steps = 48): void {
  for (let i = 0; i <= steps; i++) {
    const a = from + ((to - from) * i) / steps;
    const x = cx + rx * Math.cos(a);
    const y = cy + ry * Math.sin(a);
    if (i === 0) b.moveTo(x, y);
    else b.lineTo(x, y);
  }
}

export function buildWorld(w: number, h: number, L: CatchLayout): WorldPaths {
  const M = () => Skia.PathBuilder.Make();
  // Padded wall panels: four columns from under the portal to the floor, lit on the left edge, shaded on the right.
  const panels = M();
  const panelLight = M();
  const panelDark = M();
  const cols = 4;
  const gap = 10;
  const top = L.portalY + L.portalRy + 26;
  const bottom = L.floorY - 8;
  const pw = (w - gap * (cols + 1)) / cols;
  for (let c = 0; c < cols; c++) {
    const x = gap + c * (pw + gap);
    const rows = 3;
    const ph = (bottom - top - gap * (rows - 1)) / rows;
    for (let r = 0; r < rows; r++) {
      const y = top + r * (ph + gap);
      panels.addRRect(Skia.RRectXY(Skia.XYWHRect(x, y, pw, ph), 10, 10));
      panelLight.addRRect(Skia.RRectXY(Skia.XYWHRect(x + 3, y + 3, 7, ph - 6), 3, 3));
      panelDark.addRRect(Skia.RRectXY(Skia.XYWHRect(x + pw - 9, y + 4, 6, ph - 8), 3, 3));
    }
  }
  // The key, the free-throw circle and the three-point arc, crooked, as if they fell through the portal.
  const lines = M();
  const kx = w * 0.5;
  const ky = (top + bottom) / 2 + 30;
  const kw = w * 0.34;
  const kh = (bottom - top) * 0.42;
  lines.addRect(Skia.XYWHRect(kx - kw / 2, ky - kh / 2, kw, kh));
  lines.addCircle(kx, ky - kh / 2, kw / 2);
  arc(lines, kx, ky + kh / 2, w * 0.46, (bottom - top) * 0.62, Math.PI * 1.05, Math.PI * 1.95);
  const m = Skia.Matrix();
  m.translate(kx, ky);
  m.rotate((LINES_TILT * Math.PI) / 180);
  m.translate(-kx, -ky);
  lines.transform(m);
  // The light cone from the ring to the floor.
  const cone = M();
  cone.moveTo(L.cx - L.portalRx * 0.82, L.portalY);
  cone.lineTo(L.cx + L.portalRx * 0.82, L.portalY);
  cone.lineTo(L.cx + w * 0.62, L.floorY + 20);
  cone.lineTo(L.cx - w * 0.62, L.floorY + 20);
  cone.close();
  // Floor: the court's wood, planks running across, joints staggered, a lit front edge.
  const floor = M();
  floor.addRect(Skia.XYWHRect(0, L.floorY, w, h - L.floorY));
  const planks = M();
  const rowH = 14;
  for (let y = L.floorY + rowH, row = 0; y < h; y += rowH, row++) {
    planks.moveTo(0, y);
    planks.lineTo(w, y);
    for (let x = (row % 2) * 46 + 20; x < w; x += 92) {
      planks.moveTo(x, y - rowH);
      planks.lineTo(x, y);
    }
  }
  const floorEdge = M();
  floorEdge.moveTo(0, L.floorY);
  floorEdge.lineTo(w, L.floorY);
  // The portal's ring, seen from below: the far half behind the swirl, the near half over the balls coming out.
  const rimBack = M();
  arc(rimBack, L.cx, L.portalY, L.portalRx, L.portalRy, Math.PI, 2 * Math.PI);
  const rimFront = M();
  arc(rimFront, L.cx, L.portalY, L.portalRx, L.portalRy, 0, Math.PI);
  const rimLight = M();
  arc(rimLight, L.cx, L.portalY - 2, L.portalRx, L.portalRy, Math.PI * 0.55, Math.PI * 0.95, 20);
  return {
    panels: panels.detach(),
    panelLight: panelLight.detach(),
    panelDark: panelDark.detach(),
    lines: lines.detach(),
    cone: cone.detach(),
    floor: floor.detach(),
    planks: planks.detach(),
    floorEdge: floorEdge.detach(),
    rimBack: rimBack.detach(),
    rimFront: rimFront.detach(),
    rimLight: rimLight.detach(),
  };
}

/** The room behind everything. */
export function CatchBackdrop({ width, height, L, p }: { width: number; height: number; L: CatchLayout; p: WorldPaths }) {
  return (
    <>
      <Rect x={0} y={0} width={width} height={height}>
        <LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={[D.wallTop, D.wallMid, D.wallLow]} positions={[0, 0.4, 1]} />
      </Rect>
      <Path path={p.panels} color={colors.ink} style="stroke" strokeWidth={border.thin * 2} strokeJoin="round" opacity={0.5} />
      <Path path={p.panels} color={D.panel} />
      <Path path={p.panelLight} color={D.wallMid} opacity={0.9} />
      <Path path={p.panelDark} color={D.panelDark} />
      <Path path={p.lines} color={D.line} style="stroke" strokeWidth={LINES_W} strokeJoin="round" opacity={0.32} />
      <Path path={p.cone}>
        <LinearGradient
          start={vec(0, L.portalY)}
          end={vec(0, L.floorY)}
          colors={[`${D.light}55`, `${D.light}14`, `${D.light}00`]}
          positions={[0, 0.6, 1]}
        />
      </Path>
      <Path path={p.floor}>
        <LinearGradient start={vec(0, L.floorY)} end={vec(0, height)} colors={[D.woodLight, D.wood, D.woodDark]} positions={[0, 0.35, 1]} />
      </Path>
      <Path path={p.planks} color={D.plank} style="stroke" strokeWidth={1.5} opacity={0.55} />
      <Path path={p.floorEdge} color={colors.ink} style="stroke" strokeWidth={border.width * 2} />
      <Rect x={0} y={0} width={width} height={height}>
        <RadialGradient
          c={vec(L.cx, L.portalY + (L.floorY - L.portalY) * 0.4)}
          r={Math.max(width, height) * 0.75}
          colors={[`${D.vignette}00`, `${D.vignette}00`, `${D.vignette}B0`]}
          positions={[0, 0.55, 1]}
        />
      </Rect>
    </>
  );
}

/** The far half of the portal's ring (drawn before the swirl). */
export function PortalRimBack({ p }: { p: WorldPaths }) {
  const rimW = 9;
  return (
    <>
      <Path path={p.rimBack} color={colors.ink} style="stroke" strokeWidth={rimW + 2 * border.width} strokeCap="round" />
      <Path path={p.rimBack} color={H.rimDark} style="stroke" strokeWidth={rimW} strokeCap="round" />
    </>
  );
}

/** The near half of the portal's ring (drawn over the balls leaving it). */
export function PortalRimFront({ p }: { p: WorldPaths }) {
  const rimW = 9;
  return (
    <>
      <Path path={p.rimFront} color={colors.ink} style="stroke" strokeWidth={rimW + 2 * border.width} strokeCap="round" />
      <Path path={p.rimFront} color={H.rim} style="stroke" strokeWidth={rimW} strokeCap="round" />
      <Path path={p.rimLight} color={H.rimLight} style="stroke" strokeWidth={3} strokeCap="round" />
    </>
  );
}

export interface BasketPaths {
  shadow: SkPath;
  inside: SkPath;
  bandBack: SkPath;
  body: SkPath;
  bodyLight: SkPath;
  bodyDark: SkPath;
  holes: SkPath;
  bandFront: SkPath;
  bandW: number;
  /** Baseline of the count on the basket's front. */
  numberY: number;
}

/** The basket band's width (points). */
const BAND_W = 7;

/** The basket around x = 0: the opening's ellipse at the rim, the body down to the floor. */
export function buildBasket(L: CatchLayout): BasketPaths {
  const M = () => Skia.PathBuilder.Make();
  // The band is stroked on the opening's ellipse: its inner edge is the judged opening (L.basketHalf), so what looks caught is caught.
  const top = L.basketHalf + BAND_W / 2;
  const low = L.basketHalf * 0.84 + 4;
  const ry = 9;
  const y0 = L.rimY;
  const y1 = L.floorY - 2;
  const inside = M();
  inside.addOval(Skia.XYWHRect(-top, y0 - ry, 2 * top, 2 * ry));
  const bandBack = M();
  arc(bandBack, 0, y0, top, ry, Math.PI, 2 * Math.PI, 24);
  const bandFront = M();
  arc(bandFront, 0, y0, top, ry, 0, Math.PI, 24);
  const body = M();
  arc(body, 0, y0, top, ry, 0, Math.PI, 24);
  body.lineTo(-low, y1 - 6);
  body.quadTo(-low, y1, -low + 8, y1);
  body.lineTo(low - 8, y1);
  body.quadTo(low, y1, low, y1 - 6);
  body.close();
  // Lit from the upper left: a light strip down the left side, the right side in shade.
  const bodyLight = M();
  bodyLight.moveTo(-top + 5, y0 + 6);
  bodyLight.lineTo(-top + 14, y0 + 9);
  bodyLight.lineTo(-low + 12, y1 - 6);
  bodyLight.lineTo(-low + 4, y1 - 6);
  bodyLight.close();
  const bodyDark = M();
  bodyDark.moveTo(top - 16, y0 + 8);
  bodyDark.lineTo(top - 1, y0 + 2);
  bodyDark.lineTo(low, y1 - 6);
  bodyDark.lineTo(low - 13, y1 - 3);
  bodyDark.close();
  // Two rows of vent holes under the band, like a gym's ball bin.
  const holes = M();
  const hw = 6;
  for (let k = -2; k <= 2; k++) {
    const x = k * (top * 0.36);
    holes.addRRect(Skia.RRectXY(Skia.XYWHRect(x - hw / 2, y1 - 14, hw, 8), 3, 3));
  }
  return {
    shadow: ovalPath(low * 1.35, 7, L.floorY + 3),
    inside: inside.detach(),
    bandBack: bandBack.detach(),
    body: body.detach(),
    bodyLight: bodyLight.detach(),
    bodyDark: bodyDark.detach(),
    holes: holes.detach(),
    bandFront: bandFront.detach(),
    bandW: BAND_W,
    numberY: y0 + BASKET_H * 0.6,
  };
}

/** The back of the basket: its shadow on the floor, the dark inside and the far half of the band (the balls go in over them). */
export function BasketBack({ b }: { b: BasketPaths }) {
  return (
    <Group>
      <Path path={b.shadow} color={colors.ink} opacity={0.28} />
      <Path path={b.inside} color={D.binInside} />
      <Path path={b.bandBack} color={colors.ink} style="stroke" strokeWidth={b.bandW + 2 * border.width} strokeCap="round" />
      <Path path={b.bandBack} color={D.bandShade} style="stroke" strokeWidth={b.bandW} strokeCap="round" />
    </Group>
  );
}

/** The basket's front: the body over the balls sinking in, the near half of the band. */
export function BasketFront({ b }: { b: BasketPaths }) {
  return (
    <Group>
      <Path path={b.body} color={colors.ink} style="stroke" strokeWidth={2 * border.width} strokeJoin="round" />
      <Path path={b.body} color={D.bin} />
      <Path path={b.bodyLight} color={D.binLight} />
      <Path path={b.bodyDark} color={D.binDark} />
      <Path path={b.holes} color={D.binInside} />
      <Path path={b.bandFront} color={colors.ink} style="stroke" strokeWidth={b.bandW + 2 * border.width} strokeCap="round" />
      <Path path={b.bandFront} color={D.band} style="stroke" strokeWidth={b.bandW} strokeCap="round" />
    </Group>
  );
}

function ovalPath(rx: number, ry: number, y: number): SkPath {
  const b = Skia.PathBuilder.Make();
  b.addOval(Skia.XYWHRect(-rx, y - ry, 2 * rx, 2 * ry));
  return b.detach();
}
