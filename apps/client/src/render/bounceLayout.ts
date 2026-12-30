/**
 * The sign of a bounce, Line (#1160, ui-style 98.3): where its lines run, how much of it is left on the way
 * home, and what it keeps clear of. Pure geometry; the drawing is `bounceSpec` and `BounceView`.
 *
 * The frame of the sign: the middle of the helmet, `x` along the way home, `y` to the side of the road the
 * arrow runs over.
 */
import { easeSettle, easeTravel } from '../theme/tokens.ts';
import type { Point } from './camera.ts';
import { pathLength, slicePath } from './casedArrow.ts';
import type { Box } from './lineWait.ts';
import { BOUNCE, REWIND } from './style.ts';

const { PI } = Math;
const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));

/** The size of the sign at a zoom: about the same on the screen. */
export const bounceScale = (zoom: number): number =>
  clamp(zoom, BOUNCE.scale.least, BOUNCE.scale.most);

/** The radius of the ring round a helmet `width` wide, both in px at a scale of 1. */
export const bounceRadius = (width: number): number => width / 2 + BOUNCE.gap;

/** The whole way of the arrow round a ring of radius `r`, in steps of `step` radians. */
export function bouncePath(r: number, step = 0.09): Point[] {
  const [from, to] = [-PI * BOUNCE.from, -PI * 1.5];
  const n = Math.ceil((from - to) / step);
  const arc = Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r };
  });
  return [...arc, { x: BOUNCE.tip * r, y: r }];
}

/** The arrow `age` ticks after it began: its way so far, the body that stops inside the head, the blow. */
export interface BounceShape {
  readonly path: readonly Point[];
  readonly body: readonly Point[];
  readonly blow: readonly (readonly [Point, Point])[];
}

/** `null`: there is nothing to see yet. */
export function bounceShape(r: number, age = Infinity): BounceShape | null {
  const { grow, blow } = BOUNCE;
  const q = easeTravel(age / grow.ticks);
  if (q <= 0.12) return null;
  const whole = bouncePath(r);
  const path = slicePath(whole, 0, pathLength(whole) * q);
  const l = pathLength(path);
  const body = slicePath(path, 0, Math.max(l * 0.02, l - REWIND.ringHead.length * 0.6));
  const struck = easeSettle((age - grow.blowFrom) / grow.blowTicks);
  const ticks = [-1, 0, 1].map((s): readonly [Point, Point] => {
    const a = PI + s * blow.spread;
    const at = (d: number): Point => ({ x: Math.cos(a) * d, y: Math.sin(a) * d });
    return [at(r + blow.gap), at(r + blow.gap + blow.length * struck)];
  });
  return { path, body, blow: struck > 0 ? ticks : [] };
}

/**
 * How much of the sign is left (1 to 0) with `left` of the road still to go, when it was clearest with `from`
 * left and is gone at `end`: all in one unit. It loses strength from the first step on, a little slower at
 * first, and never stands still (the owner, 2026-12-30).
 */
export function bounceStrength(from: number, left: number, end: number): number {
  const gone = from <= end ? 1 : clamp((from - left) / (from - end));
  return 1 - gone ** BOUNCE.fade;
}

/** What stands round a place, px from its middle. */
export interface PlaceBoxes {
  /** The radius of the edge of the place. */
  readonly edge: number;
  /** The place the group was thrown off: the blow may lie on its edge. */
  readonly struck?: boolean;
  readonly boxes: readonly Box[];
}

/** Px of air between the finished sign and what stands round one place; `at`: the points of the sign from its middle. */
export function bounceAir(at: readonly Point[], half: number, place: PlaceBoxes): number {
  const into = place.struck === true ? BOUNCE.air.struck : BOUNCE.air.edge;
  let least = Infinity;
  for (const p of at) {
    least = Math.min(least, Math.hypot(p.x, p.y) - place.edge + into);
    for (const b of place.boxes) {
      const dx = Math.max(b.x0 - p.x, p.x - b.x1);
      const dy = Math.max(b.y0 - p.y, p.y - b.y1);
      least = Math.min(least, dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy));
    }
  }
  return least - half;
}

/** The share of a sign with so much air: none when it would lie on something. */
export const bounceRoom = (air: number): number => clamp(air / BOUNCE.air.full);

/** The points along the finished sign that must keep clear, and how far its ink reaches from them, px at a scale of 1. */
export function bounceTrace(width: number): {
  readonly points: readonly Point[];
  readonly half: number;
} {
  const r = bounceRadius(width);
  return { points: [...bouncePath(r, 0.25), { x: -r - 5, y: 0 }], half: 3 };
}

/** A place beside the way home, px of the map. */
export interface PlaceBeside extends Point, PlaceBoxes {}

/** A way home, px of the map: from the middle of a place or of a fight to the middle of the city. */
export interface Way {
  readonly start: Point;
  readonly home: number;
  readonly length: number;
}

/** Places looked at along a way, and the steps that then narrow its two ends. */
const LOOKS = { along: 40, narrow: 5 } as const;

/**
 * Where on the way home the sign of a helmet `width` wide stands clear of the `places`, on the side `up`:
 * what is left of the way when it first does and when it last does, px, and the share of the way in between
 * it is clear on; `null`: nowhere.
 */
export function bounceClear(
  { start, home, length }: Way,
  places: readonly PlaceBeside[],
  width: number,
  up: 1 | -1,
  k: number,
): { readonly from: number; readonly to: number; readonly share: number } | null {
  const { points, half } = bounceTrace(width);
  const reach = (bounceRadius(width) + 12) * k;
  const clear = (d: number): boolean => {
    const at = { x: start.x + Math.cos(home) * d, y: start.y + Math.sin(home) * d };
    return places.every((place) => {
      const o = { x: at.x - place.x, y: at.y - place.y };
      if (Math.hypot(o.x, o.y) > reach + place.edge + SIGNS) return true;
      const marks = points.map((p) => bouncePoint(p, o, home, up, k));
      return bounceRoom(bounceAir(marks, half * k, place)) >= 1;
    });
  };
  const found = Array.from({ length: LOOKS.along + 1 }, (_, i) =>
    clear((length * i) / LOOKS.along),
  );
  const [first, last] = [found.indexOf(true), found.lastIndexOf(true)];
  if (first < 0) return null;
  // Between a step that is clear and its neighbour that is not.
  const edge = (yes: number, no: number): number => {
    let [on, off] = [(length * yes) / LOOKS.along, (length * no) / LOOKS.along];
    if (no < 0 || no > LOOKS.along) return on;
    for (let i = 0; i < LOOKS.narrow; i++) {
      const middle = (on + off) / 2;
      if (clear(middle)) on = middle;
      else off = middle;
    }
    return on;
  };
  return {
    from: length - edge(first, first - 1),
    to: length - edge(last, last + 1),
    share: found.filter(Boolean).length / found.length,
  };
}
/** The signs of a place reach no further than this past its edge, px. */
const SIGNS = 60;

/** From the frame of a sign at `o` to the map: `home` the direction of the way home, `up` the side it runs over. */
export function bouncePoint(p: Point, o: Point, home: number, up: number, k: number): Point {
  const [c, n] = [Math.cos(home) * k, Math.sin(home) * k];
  return { x: o.x + c * p.x - n * p.y * up, y: o.y + n * p.x + c * p.y * up };
}

/** The `up` that puts the arrow on the higher side of the road; on an upright one the right side. */
export function higherSide(home: number): 1 | -1 {
  const [c, n] = [Math.cos(home), Math.sin(home)];
  if (Math.abs(c) < 0.2) return n > 0 ? -1 : 1;
  return c > 0 ? -1 : 1;
}
