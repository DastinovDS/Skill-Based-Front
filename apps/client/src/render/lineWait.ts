/**
 * Where a reinforcement waits beside a line-up and how it gets from there to its place (#1136, ui-style
 * 86). In the match it walks through the lines to the middle of the place and joins there; the picture
 * stops it on its road before its helmet, its pointer or its plate touches anybody, and once it has joined
 * its units go round the enemy's line and round the city to their own.
 *
 * CSS px round the place of the fight, unless said otherwise. Pure functions, no PixiJS.
 */
import { helmet, helmetExtent } from '../units/helmet.ts';
import { symbolScale, type Point } from './camera.ts';
import { brim, FIGURE, headLength, plateWidth } from './figureLayout.ts';
import { helmetWidth } from './helmetFit.ts';
import { unitSide } from './layout.ts';
import type { Waiting } from './lineStory.ts';
import { HELMET_LEAST } from './style.ts';
import { helmetGrow } from './unitNumber.ts';

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export const WAIT = {
  /** The air between somebody who waits and the lines, the edge of a city, its signs, px. */
  air: 5,
  /** From a plate to a sign: from here on it shows in full (`plateShare`). */
  plate: 10,
  /** The step of the search along the road, world units. */
  step: 3,
  /** On a short road it waits at most this far beside it, world units. */
  aside: 60,
  /** From the helmet of one who waits to the next one behind it, helmets. */
  queue: 1.35,
  /** The way of a unit to its place keeps this far from the middle of the enemy's helmets' boxes, px at scale 1. */
  berth: 8,
  /** From the helmet of an attacker from far out to the figure of the city, px. */
  figure: 3,
  /** The steps in which that helmet turns round the city, radians. */
  turn: 0.05,
  /** The corners of the way round a city. */
  corners: 12,
} as const;

/** The tip of the pointer of an enemy figure ahead of its middle, px (`FigureView`); `k`: px a unit of the token. */
function pointerTip(side: number, k: number, ahead: Point): number {
  const width = helmetWidth(side, false);
  const e = helmetExtent(helmet('enemy', width));
  const drawn = k * helmetGrow(width * k, HELMET_LEAST.road);
  return brim(width / 2, -e.top, e.bottom, ahead) * drawn + FIGURE.head.gap + headLength(k);
}

/**
 * The room of a piece on its road, px round its middle; `ahead` is the direction it looks. An enemy figure
 * has the room of a plate under it, whether it shows one now or not: who is seen better meanwhile stays.
 */
export function walkerBoxes(
  walker: Pick<Waiting, 'units' | 'figure'>,
  zoom: number,
  ahead: Point,
): Box[] {
  const side = unitSide(walker.units);
  const k = symbolScale(side, zoom) * zoom;
  const e = helmetExtent(helmet(walker.figure ? 'enemy' : 'own', helmetWidth(side, false)));
  const out: Box[] = [{ x0: e.left * k, y0: e.top * k, x1: e.right * k, y1: e.bottom * k }];
  if (!walker.figure) return out;
  const tip = pointerTip(side, k, ahead);
  const [hx, hy, half] = [ahead.x * tip, ahead.y * tip, 5 * k];
  out.push({ x0: hx - half, y0: hy - half, x1: hx + half, y1: hy + half });
  out.push(plateBox(e.bottom, k));
  return out;
}

/** From the middle of a piece to its foremost point on its road, px: an enemy figure has a pointer. */
export function walkerFront(walker: Pick<Waiting, 'units' | 'figure'>, zoom: number): number {
  if (!walker.figure) return walkerHalf(walker, zoom);
  const side = unitSide(walker.units);
  const k = symbolScale(side, zoom) * zoom;
  return pointerTip(side, k, { x: 1, y: 0 }) + 5 * k;
}

/** The plate under an enemy figure whose helmet reaches `bottom` units down, as `FigureView` hangs it, for two digits. */
function plateBox(bottom: number, k: number): Box {
  const { drop, height, fontSize } = FIGURE.plate;
  const y = Math.max(drop, bottom + height / 2 + 2);
  const half = plateWidth(2 * fontSize * 0.53) / 2;
  return { x0: -half * k, y0: (y - height / 2) * k, x1: half * k, y1: (y + height / 2) * k };
}

/** Half the length of a piece along its road, px. */
export function walkerHalf(walker: Pick<Waiting, 'units'>, zoom: number): number {
  const side = unitSide(walker.units);
  return (helmetWidth(side, false) / 2) * symbolScale(side, zoom) * zoom;
}

/** The air between two boxes, px; 0 or less: they touch. */
export function airBetween(a: Box, b: Box): number {
  const dx = Math.max(a.x0 - b.x1, b.x0 - a.x1);
  const dy = Math.max(a.y0 - b.y1, b.y0 - a.y1);
  return dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy);
}

/** How much of the plate of a moving figure shows beside the signs of a place: none where it would lie on one. */
export function plateShare(plate: Box, signs: readonly Box[]): number {
  const air = signs.reduce((least, b) => Math.min(least, airBetween(plate, b)), Infinity);
  return Math.min(1, Math.max(0, air / WAIT.plate));
}

/** Whether the boxes of a piece at `p` keep their air from everything in `keep`. */
export function clearOf(
  boxes: readonly Box[],
  p: Point,
  keep: readonly (Box & { readonly air: number })[],
): boolean {
  return boxes.every((b) => {
    const box = { x0: b.x0 + p.x, y0: b.y0 + p.y, x1: b.x1 + p.x, y1: b.y1 + p.y };
    return keep.every((k) => airBetween(box, k) >= k.air);
  });
}

/**
 * How far from its end of the road a piece stops, world units: it comes from `from` and goes as near as
 * it can, not nearer than `least`, without a box of its own closer to one of `keep` than its air.
 */
export function stopBefore(
  boxes: readonly Box[],
  at: (left: number) => Point,
  keep: readonly (Box & { readonly air: number })[],
  from: number,
  least: number,
): number {
  const free = (left: number): boolean => clearOf(boxes, at(left), keep);
  let last = from;
  for (let left = from; left > least; left -= WAIT.step) {
    if (!free(left)) return last;
    last = left;
  }
  return free(least) ? least : last;
}

/**
 * Where a piece waits beside a road on which there is no room for it, world units: the free place nearest
 * to `from`, where it would stop on the road, not nearer to the end of its way than half of that. `fits`:
 * whether a spot may be taken at all (not on water, on the side it already waits). `null`: nowhere near.
 */
export function besideRoad(
  boxes: readonly Box[],
  at: (left: number, aside: number) => Point,
  keep: readonly (Box & { readonly air: number })[],
  from: number,
  fits: (left: number, aside: number) => boolean = () => true,
): { readonly left: number; readonly aside: number } | null {
  const { step, aside: most } = WAIT;
  const rows = Math.floor(most / step);
  let [best, least]: [{ left: number; aside: number } | null, number] = [null, Infinity];
  for (let n = -rows; n <= rows; n++)
    for (let row = -rows; row <= rows; row++) {
      const [left, aside] = [from + n * step, row * step];
      const far = Math.hypot(n, row);
      if (row === 0 || left < from / 2 || far > rows || far >= least) continue;
      if (fits(left, aside) && clearOf(boxes, at(left, aside), keep))
        [best, least] = [{ left, aside }, far];
    }
  return best;
}

/**
 * Where the one helmet of an attacker stands from far out, round the edge of the city at `d` px from its
 * middle: at its road (`axis`), turned the shorter way until it is clear of the figure of the room at the
 * foot of the city.
 */
export function besideFigure(axis: number, d: number, helmetBox: Box, figure: Box): number {
  const clear = (a: number): boolean => {
    const [x, y] = [Math.cos(a) * d, Math.sin(a) * d];
    const b = helmetBox;
    const at = { x0: b.x0 + x, y0: b.y0 + y, x1: b.x1 + x, y1: b.y1 + y };
    return airBetween(at, figure) >= WAIT.figure;
  };
  for (let i = 0; i <= (2 * Math.PI) / WAIT.turn; i++) {
    const turned = axis + (i % 2 === 0 ? -1 : 1) * Math.ceil(i / 2) * WAIT.turn;
    if (clear(turned)) return turned;
  }
  return axis;
}

/** The line of the enemy as a box along the axis of the line-up. */
export interface Wall extends Box {
  readonly axis: number;
}

/** Whether the way from `a` to `b` leads through the inside of `box`. */
function crosses(a: Point, b: Point, box: Box): boolean {
  let [from, to] = [0, 1];
  for (const [p, d, lo, hi] of [
    [a.x, b.x - a.x, box.x0, box.x1],
    [a.y, b.y - a.y, box.y0, box.y1],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (p <= lo || p >= hi) return false;
      continue;
    }
    const [q0, q1] = [(lo - p) / d, (hi - p) / d];
    from = Math.max(from, Math.min(q0, q1));
    to = Math.min(to, Math.max(q0, q1));
  }
  return to - from > 1e-6;
}

/** How near the way from `a` to `b` comes to the middle of the place. */
function nearest(a: Point, b: Point): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const l = dx * dx + dy * dy;
  const q = l === 0 ? 0 : Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / l));
  return Math.hypot(a.x + dx * q, a.y + dy * q);
}

/**
 * The shortest way from `a` to `b` that crosses neither the enemy's line nor the city (a disc of the
 * radius `disc` round the place; 0: none). Who starts or ends inside one of them crosses it.
 */
export function wayRound(a: Point, b: Point, disc: number, wall: Wall | null): Point[] {
  const inside = (p: Point, box: Box): boolean =>
    p.x > box.x0 && p.x < box.x1 && p.y > box.y0 && p.y < box.y1;
  // In the frame of the line-up the wall stands straight.
  const [c, s] = wall === null ? [1, 0] : [Math.cos(wall.axis), Math.sin(wall.axis)];
  const turn = (p: Point): Point => ({ x: p.x * c + p.y * s, y: p.y * c - p.x * s });
  const back = (p: Point): Point => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c });
  const [from, to] = [turn(a), turn(b)];
  const box = wall === null || inside(from, wall) || inside(to, wall) ? null : wall;
  const r = Math.min(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y)) < disc ? 0 : disc;
  const open = (p: Point, q: Point): boolean =>
    (box === null || !crosses(p, q, box)) && (r === 0 || nearest(p, q) >= r - 1e-6);
  if (open(from, to)) return [a, b];
  const points: Point[] = [from, to];
  if (box !== null)
    for (const x of [box.x0 - 0.5, box.x1 + 0.5])
      for (const y of [box.y0 - 0.5, box.y1 + 0.5]) points.push({ x, y });
  if (r > 0) {
    const out = r / Math.cos(Math.PI / WAIT.corners) + 0.5;
    for (let i = 0; i < WAIT.corners; i++) {
      const angle = (i * 2 * Math.PI) / WAIT.corners;
      points.push({ x: Math.cos(angle) * out, y: Math.sin(angle) * out });
    }
  }
  const far = points.map((_, i) => (i === 0 ? 0 : Infinity));
  const via = points.map(() => 0);
  const done = new Set<number>();
  for (;;) {
    let i = -1;
    far.forEach((d, j) => {
      if (!done.has(j) && d < (far[i] ?? Infinity)) i = j;
    });
    // No way round at all: straight on.
    if (i < 0) return [a, b];
    if (i === 1) break;
    done.add(i);
    const p = points[i] as Point;
    points.forEach((q, j) => {
      const d = (far[i] as number) + Math.hypot(q.x - p.x, q.y - p.y);
      if (done.has(j) || d >= (far[j] as number) || !open(p, q)) return;
      far[j] = d;
      via[j] = i;
    });
  }
  const way: Point[] = [b];
  for (let i = via[1] as number; i !== 0; i = via[i] as number)
    way.unshift(back(points[i] as Point));
  return [a, ...way];
}

/** The point of the way `way` at the share `q` of its length. */
export function along(way: readonly Point[], q: number): Point {
  const legs = way.slice(1).map((p, i) => {
    const o = way[i] as Point;
    return Math.hypot(p.x - o.x, p.y - o.y);
  });
  let left = q * legs.reduce((sum, l) => sum + l, 0);
  for (const [i, l] of legs.entries()) {
    const [a, b] = [way[i] as Point, way[i + 1] as Point];
    if (left <= l && l > 0) {
      const f = left / l;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    left -= l;
  }
  return way.at(-1) as Point;
}
