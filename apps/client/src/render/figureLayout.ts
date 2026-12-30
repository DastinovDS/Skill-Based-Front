/**
 * Geometry and numbers of an enemy figure on a half of a road (DEC-33, #354; its look: #1207, ui-style
 * 99): a helmet with its number, the barbed head of the game's arrows in front of it, a plate with the
 * charges under a group charged in part, the figure dissolving in over `FIGURE.dissolve` units from the
 * border point, and on entering a cut, a hollow barb and a ring on the border point.
 *
 * Pure functions, no PixiJS and no DOM. Position, direction and level come from `EnemyGroup`
 * (`pos`, `toward_b`, `detail`, `units`, `charged`); nothing is decided here.
 */
import type { EnemyGroup } from '../protocol.gen.ts';
import type { Point } from './camera.ts';
import { over } from './unitNumber.ts';

export const FIGURE = {
  /**
   * The pointer, CSS px: `length` px a unit of the figure within its bounds, half its width and its notch
   * as shares of the length, how far it stands off the brim, and the way over which it goes by a city.
   */
  head: { length: 12, least: 9.5, most: 22, half: 0.54, notch: 0.3, gap: 2.2, fade: 5 },
  /**
   * The plate with the charges and a lozenge: its centre at least this far under the token centre, its
   * height, side padding, half the lozenge and the air before it; the number is never under `least` CSS
   * px on the screen.
   */
  plate: { drop: 26, height: 15, pad: 4.5, lozenge: 3.7, gap: 2.5, fontSize: 13, least: 15.4 },
  /** The figure goes from invisible to opaque over this many world units from the border point. */
  dissolve: 24,
  /** A figure first seen this close to the border point (world units) has come out of the fog. */
  entryNear: 40,
  /** The ring on entering spreads from `from` to `to` over `ringSeconds`; the cut and the barb fade over `tickSeconds`. */
  entry: { from: 6, to: 24, ringSeconds: 0.7, tickSeconds: 2, tickHalf: 11 },
} as const;

/**
 * Opacity of a figure `distance` world units from the border point inside its visible half; it is
 * opaque `reach` units from there.
 */
export function dissolveAlpha(distance: number, reach: number = FIGURE.dissolve): number {
  return Math.min(1, Math.max(0, distance / reach));
}

/**
 * The number on the plate: the charges of a group known exactly and charged in part. A full helmet says
 * all and a hatched one none, a range and a "?" stand in the helmet: `null`, no plate.
 */
export function plateText({ detail, units, charged }: EnemyGroup): string | null {
  if (detail !== 'exact' || units === null || charged === null) return null;
  return charged > 0 && charged < units ? String(charged) : null;
}

/** The width of a plate whose number is `text` px wide. */
export function plateWidth(text: number): number {
  const { pad, lozenge, gap } = FIGURE.plate;
  return text + 2 * pad + 2 * lozenge + gap;
}

/** How much larger the plate is drawn than its figure, for its least size; `s`: CSS px of a unit of the figure. */
export function plateScale(s: number): number {
  const px = FIGURE.plate.fontSize * s;
  return px > 0 ? over(px, FIGURE.plate.least) / px : 1;
}

/** The length of the pointer, CSS px, in quarters of one; `px`: CSS px of a unit of the figure. */
export function headLength(px: number): number {
  const { length, least, most } = FIGURE.head;
  return Math.round(Math.min(most, Math.max(least, length * px)) * 4) / 4;
}

/**
 * How far a helmet reaches from its middle in the direction `dir`: `half` to its sides, `up` and `down`
 * from there, by a box with round corners. The pointer stands `FIGURE.head.gap` px off it.
 */
export function brim(half: number, up: number, down: number, dir: Point): number {
  const n = 2.6;
  const [x, y] = [Math.abs(dir.x) / half, Math.abs(dir.y) / (dir.y < 0 ? up : down)];
  return (x ** n + y ** n) ** (-1 / n);
}

/** The unit vector of the direction the figure goes along the road `a` → `b`. */
export function heading(a: Point, b: Point, towardB: boolean): Point {
  const [from, to] = towardB ? [a, b] : [b, a];
  const length = Math.hypot(to.x - from.x, to.y - from.y);
  return length === 0
    ? { x: 1, y: 0 }
    : { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

/**
 * The unit vector from where a figure is drawn to the middle of the city it goes to (#1158): the
 * pointer aims from the figure, which stands beside the road, not along it. `along` when the figure
 * stands on that middle.
 */
export function aim(from: Point, city: Point, along: Point): Point {
  const length = Math.hypot(city.x - from.x, city.y - from.y);
  return length < 1 ? along : { x: (city.x - from.x) / length, y: (city.y - from.y) / length };
}

/**
 * The pointer aims at the city, off its road: for a figure moved far aside that is a sharp turn.
 * Degrees from the way of the road: full up to `full`, gone from `gone`.
 */
export const POINTER_TURN = { full: 20, gone: 30 } as const;

/**
 * How much of the pointer shows by a city: gone once it touches the ring of the city, full from
 * `fade` clear of it, in between by the distance left. `gap`: from the pointer (its tip on the way in,
 * its tail on the way out) to the ring. Both in one unit.
 */
export function pointerShare(gap: number, fade: number): number {
  return Math.min(1, Math.max(0, gap / fade));
}

/** The corners of the pointer along +x, CSS px: the tip, a barb, the notch it stands on the brim by, a barb. */
export function headCorners(length: number): number[] {
  const { half, notch } = FIGURE.head;
  return [length, 0, 0, half * length, notch * length, 0, 0, -half * length];
}

export interface EntryMarks {
  /** The ring on the border point: its radius and opacity; `null` once it has spread. */
  readonly ring: { readonly radius: number; readonly alpha: number } | null;
  /** The cut across the road and the barb behind it: their opacity; `null` after `tickSeconds`. */
  readonly tick: { readonly alpha: number } | null;
}

/**
 * The marks of a figure that came out of the fog `age` seconds ago: one ring spreading from the
 * border point, fast and then slower (none with "less motion"), and a cut that stays for 2 s, fading over its last second.
 */
export function entryMarks(age: number, reduced: boolean): EntryMarks {
  const { from, to, ringSeconds, tickSeconds } = FIGURE.entry;
  const spread = age / ringSeconds;
  const ring =
    reduced || age < 0 || spread >= 1
      ? null
      : { radius: from + (to - from) * (1 - (1 - spread) ** 3), alpha: 1 - spread };
  const tick =
    age < 0 || age >= tickSeconds ? null : { alpha: Math.min(1, Math.max(0, tickSeconds - age)) };
  return { ring, tick };
}

/** Whether a figure first seen `distance` world units from the border point came out of the fog there. */
export function cameOutOfFog(distance: number): boolean {
  return distance <= FIGURE.entryNear;
}
