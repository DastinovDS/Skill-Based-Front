/** The numbers of the sign: css px at the normal zoom if nothing else is said. */

/** The outer side of the band stands this far inside the border, world units: past the owner's band (13)
 * and a fort with its casing (12, zoomed out 17). */
export const INSET = 18;
/** The dark casing on each side, and the amber round the hollow of a broken band (at least; a quarter of its width). */
export const CASE = 1.7;
export const WALL = 1.9;

/** The line: its width, its dashes, the star of A; on the map and at the edge of the screen. */
export const LINE = {
  map: { width: 7, quiet: 1.4, dash: 30, gap: 13, mark: 10.5 },
  edge: { width: 11, quiet: 2, dash: 40, gap: 17, mark: 20 },
} as const;
/** The disc of C: its radius. */
export const SEAL = { map: 15, edge: 21 } as const;
/** The word of B; `edge`: how much larger it is there, and its tip. */
export const PLATE = { w: 92, h: 22, edge: 1.15, tip: 11 } as const;
/** The edge of the screen: the air to it, half the length of the stretch, and the way of the city past the
 * edge over which the stretch grows to its full weight. */
export const EDGE = { air: 6, half: 190, takeover: 40 } as const;

/** The beat: its period by stage, ms, and how far the band swells inwards. */
export const PULSE = { coming: 1800, fight: 1100, swell: 2.5 } as const;
/** How long the sign takes to come and to go, ms. */
export const TIMES = { in: 320, out: 160 } as const;
