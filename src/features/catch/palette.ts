/**
 * Colors of the portal and the catch scene's "other dimension" (docs/design-rules.md section 9.1, lead proposal 2026-12-09): a deep green
 * room, the arena's opposite, so the orange ball pops on it; lit only by the portal's warm light. Every shape keeps three tones.
 * Only the catch feature and the hoop's portal read these; UI tokens stay in src/ui/theme.ts.
 */
export const portal = {
  /** The swirl inside the ring: deep at the edge, lighter arms, a warm core. */
  deep: '#0B3A2E',
  mid: '#16714F',
  arm: '#2FA873',
  armLight: '#8FE3B4',
  core: '#FFF6C9',
  glow: '#FFE3A3',
} as const;

export const dimension = {
  /** The back wall: lit green near the portal's light, deep toward the corners. */
  wallTop: '#0E3B30',
  wallMid: '#17573F',
  wallLow: '#0C3127',
  /** Panels on the back wall (a lighter and a darker tone). */
  panel: '#1C6449',
  panelDark: '#124834',
  /** The court lines that fell through: cream like the court's paint. */
  line: '#FFF7E8',
  /** The warm cone of light from the portal. */
  light: '#FFE3A3',
  vignette: '#04140F',
  /** The floor strip: the court's wood. */
  woodLight: '#F6C88C',
  wood: '#E3A25E',
  woodDark: '#B87336',
  plank: '#A9652C',
  /** The catch basket: jersey red with a cream rim band. */
  bin: '#E8434F',
  binLight: '#FF7A7F',
  binDark: '#A82634',
  binInside: '#5E1420',
  band: '#FFF1D6',
  bandShade: '#E0C9A4',
} as const;
