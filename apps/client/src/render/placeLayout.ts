/**
 * What stands round a place without the capacity ring (ui-style 93, G "Foot", #1107): its edge, the
 * figure of its room at the foot, its store, and the signs on the edge (victory points, the capital's
 * star, the ground, units too many, hunger).
 *
 * Pure functions, no PixiJS. Everything is in CSS px round the middle of the place, so the signs keep
 * a least size when the map is far away, as the helmets and the names do. Every number comes from the
 * snapshot; nothing about the rules is decided here (AGENTS.md 7.1).
 */
import type { Point } from './camera.ts';
import { fitReach, ringRadius } from './cityLayout.ts';
import { FIGURE, PLACE_EDGE, SIGN, STORE, UNIT_MIN_SIDE_PX, UNIT_SIDES } from './style.ts';

export type PlaceKind = 'capital' | 'city' | 'province';
export type PlaceSide = 'own' | 'enemy' | 'nobody';

/** Units above the capacity; `left`: the share of the time to the next loss, `null`: none is lost yet. */
export interface Surplus {
  readonly n: number;
  readonly left: number | null;
}

/** What a place shows, from one snapshot. */
export interface PlaceLook {
  readonly kind: PlaceKind;
  readonly side: PlaceSide;
  /** The body of the place, world units. */
  readonly radius: number;
  readonly capacity: number;
  /** The units standing there; `null`: the player does not know how many. */
  readonly units: number | null;
  /** Their range as the view writes it ("1-2"), when only that is known. */
  readonly span: string | null;
  /** A helmet stands in the place now (a fight has taken it out of the middle). */
  readonly helmet: boolean;
  /** The colour of a charge in its store. */
  readonly color: number;
  /** Charges in the store (`null`: not known) and its places. */
  readonly stock: number | null;
  readonly room: number;
  /** Its units lack a charge and the store has none. */
  readonly short: boolean;
  /** Victory points; 0: no sign. */
  readonly vp: number;
  /** The ground helps (positive) or harms (negative) who defends here; 0: no sign. */
  readonly ground: number;
  readonly over: Surplus | null;
  /** Cut off: the share of the time left until the next charge goes; `null`: fed. */
  readonly hunger: number | null;
  /** A fight stands before it: the store does not show, its room under the city stays. */
  readonly fighting: boolean;
}

/** A length that is `at1` px at the normal zoom, grows with the camera and is never under `least`. */
export function grown(
  sign: { readonly least: number; readonly at1: number },
  zoom: number,
): number {
  return Math.max(sign.least, sign.at1 * (0.55 + 0.45 * zoom));
}

/** How far the edge steps out from its place on the map so that a helmet at its least size stays inside. */
export function edgeStep(radius: number, zoom: number): number {
  const least = Math.max(1, UNIT_MIN_SIDE_PX / (UNIT_SIDES[0] * zoom));
  const helmet = fitReach(radius) * zoom * least;
  const { room, most } = PLACE_EDGE.step;
  const half = Math.max(room.least, room.base + room.grow * zoom) / 2 + room.air;
  return Math.min(most, Math.max(0, helmet + half - ringRadius(radius) * zoom));
}

/** The middle line of the edge, CSS px from the middle of the place. */
export function edgeRadius(radius: number, zoom: number): number {
  return ringRadius(radius) * zoom + edgeStep(radius, zoom);
}

/** The same in world units: what is drawn round the edge in the units of the map (strokes, marks). */
export function edgeReach(radius: number, zoom: number): number {
  return zoom > 0 ? edgeRadius(radius, zoom) / zoom : ringRadius(radius);
}

/** The lines of an edge (their radii and widths) and how far its dark ground reaches. */
export interface EdgeLines {
  readonly lines: readonly { readonly r: number; readonly width: number }[];
  readonly outer: number;
}

/** Own: one firm line; the opponent's: two thin ones; nobody's: one thin one. A province has thinner lines. */
export function edgeLines(
  look: Pick<PlaceLook, 'kind' | 'side' | 'radius'>,
  zoom: number,
): EdgeLines {
  const rank = look.kind === 'province' ? PLACE_EDGE.province : PLACE_EDGE.city;
  const k = Math.min(PLACE_EDGE.grow.most, Math.max(1, zoom));
  const r = edgeRadius(look.radius, zoom);
  const out = look.side === 'enemy' ? r + PLACE_EDGE.enemyOut : r;
  const outer = out + (rank.own * k) / 2 + PLACE_EDGE.casing;
  if (look.side === 'own') return { lines: [{ r, width: rank.own * k }], outer };
  if (look.side === 'nobody') return { lines: [{ r, width: rank.nobody * k }], outer };
  const width = rank.enemy * k;
  return {
    lines: [
      { r: out, width },
      { r: out - rank.apart * k, width },
    ],
    outer,
  };
}

/**
 * The figure at the foot: units and room, or the room alone; `null`: an empty province says nothing.
 * `room` off: a range stands there without the room of the place.
 */
export function figureText(look: PlaceLook, room = true): string | null {
  if (!room && look.span !== null) return look.span;
  const units = look.units === null ? look.span : String(look.units);
  if (look.kind === 'province' && (units === null || units === '0')) return null;
  return `${units ?? ''}/${String(look.capacity)}`;
}

/** The figure says how many units stand there: the helmet in the place needs no number of its own. */
export function figureCounts(look: PlaceLook): boolean {
  return figureText(look) !== null && (look.units !== null || look.span !== null);
}

/** The plate of a figure, CSS px across. */
export function plateWidth(text: string): number {
  return figureWidth(text, FIGURE.size) + 2 * FIGURE.pad;
}

/** The width of a figure set in EB Garamond 700 (digits, a slash, the dash of a range), CSS px. */
export function figureWidth(text: string, size: number): number {
  let em = 0;
  for (const c of text) em += c === '/' ? 0.36 : c >= '0' && c <= '9' ? 0.48 : 0.5;
  return em * size;
}

/** Half a charge of the store across its corners, CSS px. */
export function storeSize(zoom: number): number {
  return Math.max(STORE.least, STORE.base + STORE.grow * zoom);
}

/** The middles of `room` charges of size `h` in a row round 0, a little air after every three past four. */
export function storeRow(room: number, h: number): number[] {
  const n = Math.max(0, Math.floor(room));
  const air = n > 4 ? STORE.air : 0;
  const at = (j: number): number => j * (2 * h + STORE.apart) + Math.floor(j / 3) * air;
  const half = at(Math.max(0, n - 1)) / 2;
  return Array.from({ length: n }, (_, j) => at(j) - half);
}

/** Where the parts under a place stand, CSS px below its middle; `figure`: how much of the figure shows. */
export interface Foot {
  /** The middle of the figure. */
  readonly figure: number;
  /** The middle of the row of the store. */
  readonly store: number;
  /** Where the name begins. */
  readonly bottom: number;
}

export function footOf(look: PlaceLook, zoom: number, figure: number): Foot {
  const { outer } = edgeLines(look, zoom);
  const shown = figureText(look) === null ? 0 : figure;
  const h = storeSize(zoom);
  const stored = look.stock !== null && look.room > 0;
  const store = outer + (FIGURE.size / 2 - FIGURE.sink) * shown + h + STORE.over;
  return {
    figure: outer + FIGURE.drop,
    store,
    bottom: stored
      ? store + h + STORE.casing
      : // The range under a helmet ("3-5") stands where the figure would: the name keeps clear of both.
        outer + (FIGURE.size / 2 - FIGURE.sink + FIGURE.under) * (look.span === null ? shown : 1),
  };
}

/**
 * A sign of the radius `size` on the edge at 45 degrees: up right (`side` 1) or up left (-1), `out` px
 * outside it, and never over the number of the helmet, however small the edge is.
 */
function onEdge(r: number, side: -1 | 1, out: number, size: number): Point {
  const d = Math.max(r + out, size + SIGN.clear) * Math.SQRT1_2;
  return { x: side * d, y: -d };
}

/** The laurel of the points: its radius and its middle. */
export function laurelAt(radius: number, zoom: number): Point & { readonly size: number } {
  const size = grown(SIGN.laurel, zoom);
  return { ...onEdge(edgeRadius(radius, zoom), 1, size * SIGN.laurel.out, size), size };
}

/** The star of a capital: its radius and its middle. */
export function starAt(radius: number, zoom: number): Point & { readonly size: number } {
  const size = grown(SIGN.star, zoom);
  return { ...onEdge(edgeRadius(radius, zoom), 1, SIGN.star.out, size), size };
}

/** The shield of the ground: half its height and its middle. */
export function shieldAt(radius: number, zoom: number): Point & { readonly size: number } {
  const size = grown(SIGN.shield, zoom);
  return { ...onEdge(edgeRadius(radius, zoom), -1, size * SIGN.shield.out, size), size };
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

/** A block of a unit too many: a piece of a ring, and how much of it is still full (0: an open block). */
export interface Block {
  readonly from: number;
  readonly to: number;
  readonly full: number;
  /** It has an edge of its own: the next unit to go, or a block that is open. */
  readonly rim: boolean;
}

export interface Blocks {
  readonly r0: number;
  readonly r1: number;
  /** The angles of the dark ground under them all. */
  readonly from: number;
  readonly to: number;
  readonly blocks: readonly Block[];
}

/**
 * The units above the capacity, one block each in a row outside the edge at the left, between the shield
 * and the figure (`figure` px wide), above it or beside it. The last one empties until its unit is lost; none is lost yet: all are open.
 */
export function surplusBlocks(outer: number, over: Surplus, zoom: number, figure: number): Blocks {
  const S = SIGN.surplus;
  const r0 = outer + S.apart;
  const r1 = r0 + Math.max(S.least, S.base + S.grow * zoom);
  const above = Math.asin(
    clamp01((outer + FIGURE.drop - FIGURE.size / 2 - S.casing) / (r1 + S.casing)),
  );
  const beside = Math.acos(clamp01((figure / 2 + S.casing) / r0));
  const foot = Math.max(above, beside);
  const each = Math.min(S.turn / over.n, S.wide / r0, (foot + S.low) / over.n);
  const from = Math.min(Math.PI - (each * over.n) / 2, Math.PI + S.low - each * over.n);
  const gap = Math.min(S.gap / r0, each / 5);
  const blocks = Array.from({ length: over.n }, (_, i): Block => {
    const last = i === over.n - 1;
    return {
      from: from + i * each + gap,
      to: from + (i + 1) * each - gap,
      full: over.left === null ? 0 : last ? over.left : 1,
      rim: over.left === null || last,
    };
  });
  return { r0, r1, from: from - gap, to: from + each * over.n + gap, blocks };
}

/** Where the torn link of a hungry place stands: left of the store and of the figure if it hangs as low. */
export function linkAt(
  look: PlaceLook,
  zoom: number,
  figure: number,
): Point & { readonly size: number } {
  const h = storeSize(zoom);
  const size = h * SIGN.link.size;
  const foot = footOf(look, zoom, figure);
  const row = (storeRow(look.room, h)[0] ?? 0) - h - 4 - size * 2.4;
  const text = figureText(look);
  const low = foot.figure + FIGURE.size / 2 > foot.store - size * 1.6;
  if (text === null || figure <= 0 || !low) return { x: row, y: foot.store, size };
  const beside = -figureWidth(text, FIGURE.size) / 2 - FIGURE.pad - size * 2;
  return { x: Math.min(row, beside), y: foot.store, size };
}
