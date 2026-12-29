/**
 * Where a line-up stands (#1077, ui-style 84 and 85): two ranks face each other in front of the city, or
 * over the meeting point of a road. Lengths are CSS px round the city (or the point), measured along the
 * axis, the line from the place to the side that came by the road.
 *
 * At contact, and again when a group arrives, the line-up takes the place that covers least: turned from
 * its road, a few steps outward or aside. Names, signs, other cities, orders and other line-ups are
 * boxes with a weight; water, foreign land and the outside of the map cost under the feet of a helmet.
 * Pure functions, no PixiJS.
 */
import type { Point } from './camera.ts';
import type { Place, Slot } from './lineDrill.ts';
import { OUTSIDE, WATER, type LandAt } from './lineLand.ts';

export interface Stand extends Point {
  /** The size of the helmet, 1 is the baked one. */
  readonly s: number;
}

type Pair<T> = readonly [T, T];

/** Index of the side at the place (0) and of the side that stands outside (1) in the pairs of a field. */
export const INNER = 0;
export const OUTER = 1;

export interface Field {
  /** The angle from the place towards the side that stands outside. */
  readonly axis: number;
  /** The radius of the edge of the city; 0 on a road. */
  readonly ring: number;
  /** The scale of the helmets. */
  readonly k: number;
  /** How much farther out than usual the whole line-up stands; on a road, how far along it. */
  readonly push: number;
  /** How far the line-up has moved sideways, off its axis. */
  readonly slide: number;
  /** The ranks behind the first of the inner and the outer side. */
  readonly depth: Pair<number>;
  /** Somebody of the inner, the outer side carries a chevron: its helmets get the room for one. */
  readonly marks: Pair<boolean>;
}

/** The lengths of a line-up at scale 1, CSS px. */
export const LINE = {
  /** The room of one helmet: its width, its height without and with a chevron over it. */
  room: { w: 22, h: 19.5, marked: 27 },
  /** From front to front, and from rank to rank. */
  gap: 42,
  ranks: 27,
  /** Half a helmet: how far a unit without its charge stands behind its place. */
  fall: 10,
  /** The step of the next to shoot. */
  step: 4,
  /** From the edge of the city to the rearmost helmet. */
  air: 13,
} as const;

/** The scale of the helmets at the camera scale `zoom` (CSS px per world unit). */
export function lineScale(zoom: number): number {
  return Math.min(1.4, Math.max(0.95, 1.08 * Math.sqrt(zoom)));
}

/**
 * From helmet to helmet in the direction `a`. A chevron stands over its helmet, so a line that runs up
 * the screen needs more room than one that runs across it.
 */
function pitch(f: Field, side: 0 | 1, a: number): number {
  const h = f.marks[side] ? LINE.room.marked : LINE.room.h;
  return f.k / Math.hypot(Math.cos(a) / LINE.room.w, Math.sin(a) / h);
}

/** The place of `slot` of the side `INNER` or `OUTER`. */
export function standAt(f: Field, side: 0 | 1, slot: Slot): Stand {
  const { k, ring, axis, push } = f;
  const back =
    (slot.row * LINE.ranks + (slot.back ? LINE.fall : 0) - (slot.up ? LINE.step : 0)) * k;
  const half = (LINE.gap / 2) * k;
  // On a road both sides stand off the meeting point; at a city the inner side has the room for all its
  // ranks and for the fall-back between its front and the edge of the city.
  const middle =
    ring === 0
      ? push
      : ring + push + (LINE.air + LINE.fall + f.depth[INNER] * LINE.ranks) * k + half;
  const along = middle + (side === OUTER ? 1 : -1) * (half + back);
  const across = slot.x * pitch(f, side, axis + Math.PI / 2) + f.slide;
  return {
    x: Math.cos(axis) * along - Math.sin(axis) * across,
    y: Math.sin(axis) * along + Math.cos(axis) * across,
    s: k,
  };
}

/** A square a helmet may fill, CSS px round the place. */
export interface Foot extends Point {
  readonly half: number;
}

/** The ground a line-up may fill: every place of its ranks, also fallen back. */
export function footprint(f: Field, places: Pair<readonly Place[]>): Foot[] {
  return ([INNER, OUTER] as const).flatMap((side) =>
    places[side].flatMap((p) =>
      [false, true].map((back) => {
        const at = standAt(f, side, { ...p, up: false, back });
        return { x: at.x, y: at.y, half: 10 * at.s };
      }),
    ),
  );
}

/** Something a line-up should not cover, CSS px of the map; `w`: how bad a covered px is. */
export interface Block {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly w: number;
}

/** What the search for a place reads. */
export interface GroundPlan {
  /** The city or the meeting point, CSS px of the map. */
  readonly origin: Point;
  /** The usual place: across the road the attack came by. */
  readonly base: Field;
  readonly places: Pair<readonly Place[]>;
  /** On a road: which way along it leads away from the nearer end (1 or -1); `null`: at a city. */
  readonly away: 1 | -1 | null;
  readonly blocks: readonly Block[];
  /** Whose land a point of the map is, world units. */
  readonly land: LandAt;
  /** The cities whose land is the ground of this fight. */
  readonly homes: ReadonlySet<number>;
  readonly zoom: number;
  /** Where the line-up stood until now: it moves only for a good reason. */
  readonly before: Field | null;
}

/** The turns, the steps and the prices of the search. */
const SEARCH = {
  /** At a city: turns of 5 degrees each way (55 in all), steps outward, steps aside. */
  turn: { step: (5 * Math.PI) / 180, most: 11, price: 5 },
  out: { step: 7, most: 4, price: 30 },
  aside: { step: 9, most: 3, price: 12 },
  /** On a road: steps along it (back towards the nearer end, away from it) and aside. */
  along: { step: 7, back: 4, on: 12, price: 13, backPrice: 26 },
  roadAside: { most: 2, price: 14 },
  /** Under each foot: no ground, the land of a city that has no part in the fight, off the map. */
  water: 90,
  foreign: 55,
  outside: 90,
  /** What a move from where it stands costs: per radian, per px. */
  drift: { turn: 300, px: 8 },
  /** Nothing farther than this from the place can be covered, CSS px. */
  reach: 260,
} as const;

/** What the place `f` covers; stops counting once it is no better than `limit`. */
function costOf(plan: GroundPlan, blocks: readonly Block[], f: Field, limit: number): number {
  const { origin: o, zoom } = plan;
  const feet = [
    [0, 6 * f.k],
    [-7 * f.k, 0],
    [7 * f.k, 0],
  ] as const;
  let sum = 0;
  for (const p of footprint(f, plan.places)) {
    const x = p.x + o.x;
    const y = p.y + o.y;
    for (const b of blocks) {
      const dx = Math.min(x + p.half, b.x1) - Math.max(x - p.half, b.x0);
      const dy = Math.min(y + p.half * 0.8, b.y1) - Math.max(y - p.half * 1.3, b.y0);
      if (dx > 0 && dy > 0) sum += dx * dy * b.w;
    }
    for (const [dx, dy] of feet) {
      const land = plan.land((x + dx) / zoom, (y + dy) / zoom);
      if (land === WATER) sum += SEARCH.water;
      else if (land === OUTSIDE) sum += SEARCH.outside;
      else if (!plan.homes.has(land)) sum += SEARCH.foreign;
    }
    if (sum >= limit) return sum;
  }
  return sum;
}

/** Finds the ground of a line-up: the place of least cost, a move away from the usual one costs too. */
export function findField(plan: GroundPlan): Field {
  const { base, before, origin: o } = plan;
  const R = SEARCH.reach;
  const blocks = plan.blocks.filter(
    (b) => b.x1 > o.x - R && b.x0 < o.x + R && b.y1 > o.y - R && b.y0 < o.y + R,
  );
  let best = before === null ? base : { ...base, ...pick(before) };
  let least = costOf(plan, blocks, best, Infinity);
  const attempt = (f: Field, price: number): void => {
    const drift =
      before === null
        ? 0
        : Math.abs(f.axis - before.axis) * SEARCH.drift.turn +
          (Math.abs(f.push - before.push) + Math.abs(f.slide - before.slide)) * SEARCH.drift.px;
    const fixed = price + drift;
    if (fixed >= least - 0.5) return;
    const cost = fixed + costOf(plan, blocks, f, least - fixed);
    if (cost < least - 0.5) {
      least = cost;
      best = f;
    }
  };
  if (plan.away === null) {
    const { turn, out, aside } = SEARCH;
    for (let d = -turn.most; d <= turn.most; d++)
      for (let n = 0; n <= out.most; n++)
        for (let s = -aside.most; s <= aside.most; s++)
          attempt(
            {
              ...base,
              axis: base.axis + d * turn.step,
              push: n * out.step * base.k,
              slide: s * aside.step * base.k,
            },
            d * d * turn.price + n * out.price + s * s * aside.price,
          );
    return best;
  }
  const { along, roadAside, aside } = SEARCH;
  for (let n = -along.back; n <= along.on; n++)
    for (let s = -roadAside.most; s <= roadAside.most; s++)
      attempt(
        { ...base, push: plan.away * n * along.step * base.k, slide: s * aside.step * base.k },
        Math.abs(n) * (n < 0 ? along.backPrice : along.price) + s * s * roadAside.price,
      );
  return best;
}

const pick = (f: Field): Pick<Field, 'axis' | 'push' | 'slide'> => ({
  axis: f.axis,
  push: f.push,
  slide: f.slide,
});

/** The same place in the lengths of another zoom: `ring` and `k` are of the zoom, the choice is kept. */
export function rescale(f: Field, ring: number, k: number): Field {
  const q = k / f.k;
  return { ...f, ring, k, push: f.push * q, slide: f.slide * q };
}
