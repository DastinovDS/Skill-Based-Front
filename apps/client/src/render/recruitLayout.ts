/**
 * The recruit stack over a city (#1084, ui-style 87): how big its helmets are, where they stand, how far the
 * three parts of the unit under way have come, and the way of a made unit. Pure functions, no PixiJS.
 *
 * CSS px from the middle of the city, y down. `edge` is the outer side of the edge of the place
 * (`edgeLines(...).outer`), `angle` the direction of the seat, `w` the width of a helmet. Nothing about
 * the rules is decided here: the queue, its progress and its events come from the server.
 */
import { easeSettle, easeTravel } from '../theme/tokens.ts';
import type { Point } from './camera.ts';
import { RECRUIT } from './style.ts';

/** Half the drawing of a helmet against its width, without the casing. */
export const HALF = { x: 0.48, y: 0.43 } as const;

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** Where the stack of a city stands: one seat for the whole match (`recruitSeats.ts`). */
export interface Seat {
  readonly angle: number;
  /** In a fight the row stands to one side of the seat, -1 (left, or higher beside a city) to 1. */
  readonly lean: number;
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const mix = (a: number, b: number, q: number): number => a + (b - a) * q;
const share = (x: number, [from, to]: readonly [number, number]): number =>
  clamp01((x - from) / (to - from));
const soft = (x: number): number => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(x));

/** `q` of the way from the colour `a` to `b`. */
export function mixColor(a: number, b: number, q: number): number {
  const part = (s: number): number => Math.round(mix((a >> s) & 255, (b >> s) & 255, q)) << s;
  return part(16) | part(8) | part(0);
}

/** A helmet grows and shrinks less than the map does. */
const grown = (zoom: number): number =>
  Math.min(RECRUIT.grow.most, Math.max(RECRUIT.grow.least, zoom ** RECRUIT.grow.power));

export const sizeAt = (zoom: number): number => RECRUIT.size * grown(zoom);
export const fightSizeAt = (zoom: number): number => RECRUIT.fight.size * grown(zoom);
export const gapAt = (zoom: number): number =>
  RECRUIT.gap.at1 * Math.min(RECRUIT.gap.most, Math.max(RECRUIT.gap.least, zoom));

/** The seat is above or under the city, not beside it. */
export const lying = (angle: number): boolean => Math.abs(Math.sin(angle)) > 0.7;
/** The side the stack leans to: 1 right, -1 left. */
export const sideOf = (angle: number): 1 | -1 => (Math.cos(angle) < -0.2 ? -1 : 1);

/** The middle of the front helmet. */
export function frontAt(angle: number, edge: number, w: number, gap: number): Point {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const { pad } = RECRUIT;
  const reach = Math.abs(c) * (HALF.x * w + pad) + Math.abs(s) * (HALF.y * w + pad);
  const d = edge + gap + reach;
  return { x: c * d, y: s * d };
}

/** The `j`-th helmet behind the front one, in widths from it. */
export const stepAt = (j: number, angle: number): Point => ({
  x: RECRUIT.step.x * j * sideOf(angle),
  y: -RECRUIT.step.y * j,
});

/**
 * The `j`-th helmet of the row of `n` at the edge in a fight, in widths from the seat: above or under the
 * city it lies round the seat, `lean` to one side; beside the city it leads away from it.
 */
export function rowAt(j: number, n: number, { angle, lean }: Seat): Point {
  const x = j * RECRUIT.fight.step * sideOf(angle);
  if (!lying(angle)) return { x, y: lean * 0.7 };
  const all = (n - 1) * RECRUIT.fight.step;
  return { x: x - (all / 2) * sideOf(angle) + lean * (all / 2 + 0.5), y: 0 };
}

export const boxAt = (x: number, y: number, w: number, pad = 1): Box => ({
  x0: x - HALF.x * w - pad,
  y0: y - HALF.y * w - pad,
  x1: x + HALF.x * w + pad,
  y1: y + HALF.y * w + pad,
});

export const moveBox = (b: Box, dx: number, dy: number): Box => ({
  x0: b.x0 + dx,
  y0: b.y0 + dy,
  x1: b.x1 + dx,
  y1: b.y1 + dy,
});

/** The boxes of a stack of three at a seat: in full, and as the row of a fight. */
export function footprint(seat: Seat, edge: number, zoom: number): { full: Box[]; small: Box[] } {
  const place = (w: number, gap: number, at: (j: number) => Point): Box[] => {
    const f = frontAt(seat.angle, edge, w, gap);
    return [0, 1, 2].map((j) => boxAt(f.x + at(j).x * w, f.y + at(j).y * w, w));
  };
  return {
    full: place(sizeAt(zoom), gapAt(zoom), (j) => stepAt(j, seat.angle)),
    small: place(fightSizeAt(zoom), RECRUIT.fight.gap, (j) => rowAt(j, 3, seat)),
  };
}

/**
 * How far the row of a fight moves along the edge to make room for an attack from the direction `road`
 * over its side (`null`: not known); beside a city it is only one helmet high.
 */
export function asideAt(angle: number, road: number | null): number {
  if (road === null) return 0;
  const d = turn(road, angle);
  const { over, beside } = RECRUIT.fight.aside;
  return (d < 0 ? -1 : 1) * (lying(angle) ? over : beside) * clamp01((1.75 - Math.abs(d)) / 0.8);
}

/** The shorter way round from the angle `from` to `to`. */
function turn(from: number, to: number): number {
  const d = (to - from) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d;
}

/** One part of the unit under way: how much it shows, how light it is, how far it still has to come. */
export interface Part {
  readonly alpha: number;
  /** 1: white, it is on its way; 0: the colour of the player, it lies in its place. */
  readonly light: number;
}

/** The three parts as `made` (0..1) of the unit is done; the ways in CSS px at the normal zoom. */
export interface Parts {
  readonly brim: Part & { readonly x: number; readonly y: number };
  readonly strap: Part & { readonly turn: number };
  readonly lining: Part & { readonly y: number };
  readonly shell: Part & { readonly y: number };
  /** The inside of the whole helmet comes with the shell. */
  readonly inside: number;
}

/** How light a part is `q` seconds after its work began. */
export const lightAt = (q: number): number => 1 - soft(share(q, RECRUIT.parts.dark));

/**
 * `halt` 0..1: nothing is made (a fight), only the parts in their place show and none is light. `still`
 * (less motion): a part is there when its second is over.
 */
export function partsAt(made: number, halt: number, still: boolean): Parts {
  const P = RECRUIT.parts;
  const at = clamp01(made) * P.count;
  const there = Math.floor(at + 1e-6);
  const part = (i: number): Part => ({
    alpha: i < there ? 1 : at <= i || still ? 0 : soft(share(at - i, P.seen)) * (1 - halt),
    light: still ? 0 : lightAt(at - i) * (1 - halt),
  });
  const come = (
    i: number,
    moves: readonly [number, number],
    ease: (q: number) => number,
  ): number => (i < there ? 1 : ease(share(at - i, moves)));
  const off = 1 - come(0, P.brim.moves, easeSettle);
  const swing = come(0, P.strap.moves, easeTravel);
  const down = come(2, P.shell.moves, easeTravel);
  const [brim, lining, shell] = [part(0), part(1), part(2)];
  return {
    brim: { ...brim, x: P.brim.x * off, y: P.brim.y * off },
    strap: {
      ...brim,
      alpha: brim.alpha * share(swing, [0, 0.15]),
      turn: P.strap.turn * (1 - swing),
    },
    lining: { ...lining, y: P.lining.y * (1 - come(1, P.lining.moves, easeTravel)) },
    shell: { ...shell, y: P.shell.y * (1 - down) },
    inside: shell.alpha * share(down, [0.6, 1]),
  };
}

/** How far a made unit without room steps back from the barrier, `age` ticks after it was made. */
export function nudgeAt(age: number): number {
  const { by, ticks, times } = RECRUIT.full.nudge;
  return age < 0 || age >= ticks * times
    ? 0
    : by * (0.5 - 0.5 * Math.cos((2 * Math.PI * age) / ticks));
}

/** A made unit on its way, `q` (0..1) of it done. */
export interface Flight {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly alpha: number;
}

/** From the seat into the middle of the city, where it fades into the helmet standing there. */
export function enterAt(q: number, seat: Seat, edge: number, zoom: number): Flight {
  const w = sizeAt(zoom);
  const f = frontAt(seat.angle, edge, w, gapAt(zoom));
  const e = easeTravel(q);
  return {
    x: f.x * (1 - e),
    y: f.y * (1 - e),
    w: mix(w, Math.min(w * 1.05, edge * 1.1), e),
    alpha: 1 - share(q, [RECRUIT.enter.fades, 1]),
  };
}

/** Round the edge to `to`, where its group (`size` wide there) walks on the road to its rally point. */
export function walkAt(
  q: number,
  seat: Seat,
  edge: number,
  zoom: number,
  to: Point,
  size: number,
): Flight {
  const w = sizeAt(zoom);
  const f = frontAt(seat.angle, edge, w, gapAt(zoom));
  const e = easeTravel(q);
  const a = seat.angle + turn(seat.angle, Math.atan2(to.y, to.x)) * e;
  const far = mix(Math.hypot(f.x, f.y), Math.hypot(to.x, to.y), e);
  // It meets its group at the end, however near to the city that still is.
  const r = Math.max(far, mix(edge + RECRUIT.walk.clear, 0, share(q, [0.85, 1])));
  return { x: Math.cos(a) * r, y: Math.sin(a) * r, w: mix(w, size, e), alpha: 1 };
}
