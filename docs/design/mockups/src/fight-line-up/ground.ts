/**
 * Where a line-up stands, css px round the city (or the meeting point of a road): two ranks face each
 * other in front of the city. Everything is measured along the axis, the line from the place to the
 * enemy.
 */
import type { Slot } from './drills.ts';

export interface Pt {
  readonly x: number;
  readonly y: number;
}
export interface Stand extends Pt {
  /** The size of the helmet, 1 is the usual one of the line-up. */
  readonly s: number;
}

type Pair<T> = readonly [T, T];

export interface Field {
  /** The angle from the place towards the side that stands outside. */
  readonly axis: number;
  /** The radius of the capacity ring, css px; 0 on a road. */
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

/** The room of one helmet, css px at scale 1: its width, its height without and with a chevron over it. */
const ROOM = { w: 22, h: 19.5, marked: 27 } as const;
/** From front to front, from rank to rank. */
const GAP = 42;
const RANKS = 27;
/** Half a helmet: how far a unit without its charge stands behind its place. */
export const FALL = 10;
/** The step of the next to shoot. */
const STEP = 4;
/** From the capacity ring to the rearmost helmet. */
const AIR = 13;

/**
 * From helmet to helmet in the direction `a`. A chevron stands over its helmet, so a line that runs up
 * the screen needs more room than one that runs across it.
 */
function pitch(f: Field, outer: boolean, a: number): number {
  const h = f.marks[outer ? 1 : 0] ? ROOM.marked : ROOM.h;
  return f.k / Math.hypot(Math.cos(a) / ROOM.w, Math.sin(a) / h);
}

/** The place of `slot`; `outer`: the side that came by the road (an attacker), else the one at the city. */
export function standAt(f: Field, outer: boolean, slot: Slot): Stand {
  const { k, ring, axis, push } = f;
  const back = (slot.row * RANKS + (slot.back ? FALL : 0) - (slot.up ? STEP : 0)) * k;
  const half = (GAP / 2) * k;
  // On a road both sides stand off the meeting point; at a city the inner side has the room for all its
  // ranks and for the fall-back between its front and the ring.
  const middle = ring === 0 ? push : ring + push + (AIR + FALL + f.depth[0] * RANKS) * k + half;
  const along = middle + (outer ? 1 : -1) * (half + back);
  const across = slot.x * pitch(f, outer, axis + Math.PI / 2) + f.slide;
  return {
    x: Math.cos(axis) * along - Math.sin(axis) * across,
    y: Math.sin(axis) * along + Math.cos(axis) * across,
    s: k,
  };
}

/** The boxes a line-up may fill, css px round the place: every place of its ranks, fallen back too. */
export function footprint(f: Field, places: Pair<readonly { x: number; row: number }[]>): (Pt & { half: number; outer: boolean })[] {
  return places.flatMap((list, i) =>
    list.flatMap((p) =>
      [false, true].map((back) => {
        const at = standAt(f, i === 1, { ...p, up: false, back });
        return { x: at.x, y: at.y, half: 10 * at.s, outer: i === 1 };
      }),
    ),
  );
}
