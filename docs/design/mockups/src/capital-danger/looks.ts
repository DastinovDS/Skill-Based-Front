/** The numbers of the sign: css px at the normal zoom if nothing else is said. */

/** The outer side of the outline stands this far inside the border, world units: past the owner's band (13)
 * and a fort with its casing (12, zoomed out 17). */
export const INSET = 18;

/** Round 1: the band, its casing on each side and the amber round the hollow of a broken one. */
export const ROUND1 = { case: 1.7, wall: 1.9, map: { width: 7, dash: 30, gap: 13 }, edge: { width: 11, dash: 40, gap: 17 }, swell: 2.5 } as const;

/** The dark each side of a fine line, and the darker ground under a whole outline. */
export const CUT = { side: 1.1, alpha: 0.8, bed: 0.34, edgeBed: 0.86 } as const;

/** The outlines of round 2: every line of them, on the map and at the edge of the screen. `depth`: from the
 * first line to the last; `full`: the one full rule of a neatline. The breadth comes from the pattern, never from a broad line. */
export const OUTLINE = {
  map: { full: 3, line: 1.7, hair: 1.3, depth: 9.5, dash: 27, gap: 12 },
  edge: { full: 3.8, line: 2, hair: 1.5, depth: 12, dash: 34, gap: 15 },
} as const;

/** The seal: its radius. */
export const SEAL = { map: 14, edge: 22 } as const;
/** The edge of the screen: the air to it, half the length of the stretch, and the way of the city past the
 * edge over which the stretch grows to its full weight; how long before its ends it begins to run out. */
export const EDGE = { air: 6, half: 190, takeover: 40, runOut: 80 } as const;

/** The beat: its period by stage, ms. */
export const PULSE = { coming: 1800, fight: 1100 } as const;
/** How long the sign takes to come and to go, ms. */
export const TIMES = { in: 320, out: 160 } as const;
