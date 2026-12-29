/**
 * The goal marks of a tutorial card on the map (`docs/design/tutorial.md`, section 8, "Compass"):
 * what the coach asks the map to mark, and the timing of their motion. Plain data and functions,
 * no PixiJS (the view is `coachMarkView.ts`). The motion stops by itself (WCAG 2.2.2): the compass
 * points turn once, the glow breathes four times, a terrain of the marks in turn flashes twice when
 * its page shows (the player turns the pages, review 5 P9); under "less motion" everything shows
 * still at once.
 */

/** One terrain of the marks in turn (I.7): its places and the word of the card it lights. */
export interface CoachTurn {
  /** The label beside the first place (a terrain name of the dictionary). */
  readonly label: string;
  readonly nodes: readonly number[];
}

export interface CoachMarks {
  /** Changes whenever another card shows: the motion starts again. */
  readonly seq: number;
  /** When the card showed, `performance.now()` ms. */
  readonly since: number;
  /** Places to ring; `ring`: the wide ring of capacity and fights. */
  readonly nodes: readonly { readonly id: number; readonly ring: boolean }[];
  /** The own group standing in each of these places is ringed. */
  readonly groupsAt: readonly number[];
  /**
   * The enemy figure seen on a road that touches each of these places is ringed, followed as it
   * walks (#1054, II.4: the raid on Coldwell).
   */
  readonly enemies?: readonly number[];
  /**
   * Roads ruled by two rails and a chevron, by their two end nodes (the chevron points from the
   * first to the second): the first match's hints. A chapter's road marks light the charges
   * moving on the road instead (`charges`, review 5 P8: the map draws its own arrows there).
   */
  readonly roads: readonly (readonly [number, number])[];
  /** Roads whose moving charges (the packets) are lit, each one, by their two end nodes (P8). */
  readonly charges: readonly (readonly [number, number])[];
  /** The laurel of these cities' points is ringed. */
  readonly vpBadges: readonly number[];
  /** The figure of the room of these places shows and is lit itself (review 4, P3). */
  readonly capacities: readonly number[];
  /** The warehouse row under these places is lit itself (P3). */
  readonly warehouses: readonly number[];
  /** The count under the group in these places (an enemy's range, "1-2") is lit itself (P3). */
  readonly counts: readonly number[];
  /**
   * The marks in turn: the terrains up to `turn` keep their labels, the area of `turns[turn]`
   * flashes (P4) when its page shows and stays outlined; or null.
   */
  readonly turns: readonly CoachTurn[] | null;
  /** The terrain on the map now (the card's page, P9). */
  readonly turn: number;
  /** When that page showed, `performance.now()` ms: its area flashes from then. */
  readonly turnSince: number;
  /**
   * A focus phase (P5): no Compass; the map is dimmed but for the places and warehouse rows above
   * and the charges moving on the roads of `charges`, where the charges are made and carried.
   */
  readonly focus: boolean;
}

/** The look of a Compass mark in world units (the walkthrough's marks at the map's fit scale). */
export const COMPASS = {
  /** From the edge of the place to the inner ring. */
  gap: 9,
  /** From the inner ring to the outer, dashed one. */
  step: 6,
  /** The wide ring (capacity, a fight) stands this much further out. */
  wide: 5,
  /** Around the laurel of a city's points: at least `badge`, `badgeClear` outside a bigger one. */
  badge: 14,
  badgeClear: 3,
  /** Around an enemy figure on a road. */
  figure: 15,
  /** The rails of a road mark stand this far either side of the road. */
  rail: 9,
  /** The compass points: half length and half width. */
  point: { length: 7.5, width: 3.6 },
  /** One turn of the points, ms. */
  spinMs: 9000,
  /** One breath of the glow, ms; it breathes this many times. */
  breatheMs: 2400,
  breaths: 4,
  /** The flash of a terrain of the marks in turn, ms (two pulses), then its outline rests. */
  turnMs: 2000,
  /** An element mark (capacity, warehouse, count): the glow and rim stand this far out. */
  element: { pad: 4.5, glow: 7 },
  /** A focus phase: how dark the rest of the map goes, and the fade in and out, ms. */
  focus: { dim: 0.5, fadeMs: 600, pad: 10 },
  /** A lit charge on a road (P8): the hole of the focus around it and its ivory ring, world units. */
  charge: { hole: 16, ring: 10 },
} as const;

/** The flash of a terrain area when its page shows (0..1): two soft pulses in 2 s, then 0. */
export function turnFlash(ms: number, reduced: boolean): number {
  if (reduced || ms >= COMPASS.turnMs) return 0;
  const t = Math.max(0, Math.min(1, ms / COMPASS.turnMs));
  // Two pulses, eased: up, down, up, down.
  return Math.sin(t * Math.PI * 2) ** 2;
}

/** The darkness of a focus phase `ms` after it began: fades in, then holds. */
export function focusDim(ms: number, reduced: boolean): number {
  if (reduced) return COMPASS.focus.dim;
  const t = Math.max(0, Math.min(1, ms / COMPASS.focus.fadeMs));
  return COMPASS.focus.dim * (0.5 - Math.cos(t * Math.PI) / 2);
}

/** The rotation of the compass points `ms` after the card showed (radians): one eased turn. */
export function compassTurn(ms: number, reduced: boolean): number {
  if (reduced || ms >= COMPASS.spinMs) return 0;
  const t = Math.max(0, ms) / COMPASS.spinMs;
  // cubic-bezier(.65,0,.35,1) of the mockup, approximated by an ease in and out.
  const eased = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  return eased * 2 * Math.PI;
}

/** The alpha of the soft glow `ms` after the card showed: it breathes, then rests. */
export function compassGlow(ms: number, reduced: boolean): number {
  const rest = 0.6;
  if (reduced) return rest;
  const total = COMPASS.breatheMs * COMPASS.breaths;
  if (ms >= total) return rest;
  const phase = (Math.max(0, ms) % (2 * COMPASS.breatheMs)) / COMPASS.breatheMs;
  const k = phase <= 1 ? phase : 2 - phase;
  const eased = 0.5 - Math.cos(k * Math.PI) / 2;
  return 0.25 + 0.6 * eased;
}

/**
 * How far the Compass of a place reaches from its centre (world units): its outer ring and the
 * compass points, for what must stand clear of it (the bonus counter over a target, P7).
 */
export function compassReach(ringRadius: number, wide: boolean): number {
  return ringRadius + COMPASS.gap + COMPASS.step + COMPASS.point.length + (wide ? COMPASS.wide : 0);
}
