/**
 * The swoosh between the court and the catch scene (docs/design-rules.md section 9.1), as pure functions of its progress k (0 = the
 * court, 1 = the catch scene; the play field animates k with an ease). The court zooms into the hoop; the catch scene grows from the
 * hoop's spot and shows through a round opening, the portal, that widens from the rim's size until it covers the screen.
 */

/** The court's zoom into the hoop at k = 1. */
export const COURT_ZOOM = 9;
/** The catch scene's scale at k = 0. */
export const SCENE_FROM = 0.12;
/** The opening covers the screen at this k. */
const COVER_AT = 0.85;

/** The court's scale about the hoop: exponential, so the flight into the hoop has an even speed. */
export function courtZoom(k: number): number {
  'worklet';
  return Math.pow(COURT_ZOOM, k < 0 ? 0 : k > 1 ? 1 : k);
}

/** The catch scene's scale about the hoop's spot. */
export function sceneScale(k: number): number {
  'worklet';
  const c = k < 0 ? 0 : k > 1 ? 1 : k;
  return SCENE_FROM + (1 - SCENE_FROM) * c;
}

/** The opening's radius on screen (points): startR at k = 0, growing evenly (exponentially) to past coverR at COVER_AT. */
export function irisRadius(k: number, startR: number, coverR: number): number {
  'worklet';
  const u = k / COVER_AT;
  if (u >= 1) return coverR * 1.05;
  if (u <= 0 || !(startR > 0) || !(coverR > startR)) return startR;
  return startR * Math.pow(coverR / startR, u);
}

/** The distance from a point to the farthest screen corner: an opening of this radius around it covers the screen. */
export function coverRadius(px: number, py: number, width: number, height: number): number {
  const dx = Math.max(px, width - px);
  const dy = Math.max(py, height - py);
  return Math.sqrt(dx * dx + dy * dy);
}
