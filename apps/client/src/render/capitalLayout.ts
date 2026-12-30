/**
 * The numbers of the sign of the own capital in danger (#1089, ui-style 89 and 92: the outline 3 Rays with
 * the seal), how it stands at a moment, and where its seal goes. CSS px at the normal zoom if nothing else
 * is said. Pure, no PixiJS.
 */
import type { CapitalDanger } from '../match/capitalDanger.ts';
import { DURATION, easeSettle } from '../theme/tokens.ts';
import type { Point } from './camera.ts';
import { exitOf, onRect, rectTrack, shrink } from './capitalTrack.ts';
import type { Box } from './lineWait.ts';

/** The rule of the outline stands this far inside the border, world units: past the owner's band (13) and a
 * fort with its casing (12, zoomed out 17). */
export const INSET = 18;

/**
 * The outline on the map and at the edge of the screen: the rule, the strokes off it into the land (`depth`:
 * the length they are measured by) and how far apart they stand (`pitch`). Broken, it lies in pieces of
 * `piece.on` spaces between strokes with `piece.off` left out: 26 px and 15.6 on the map, 32 and 19 at the edge.
 */
export const RAYS = {
  map: { line: { coming: 1.5, fighting: 1.8 }, depth: 9.5, pitch: 5.2 },
  edge: { line: { coming: 2, fighting: 2 }, depth: 12, pitch: 6.4 },
  piece: { on: 5, off: 3 },
  /** The strokes as parts of `depth`: all alike when they come, long and short in turn in a fight. */
  stroke: { coming: 0.62, long: 1.12, short: 0.6 },
  /** What the beat adds to a stroke, and the light it gives the amber. */
  grow: 0.24,
  light: 0.28,
} as const;

/** The dark each side of an amber line, and the darker ground under the outline (`farBed`: at the far zoom). */
export const CUT = {
  side: 1.1,
  rule: 0.8,
  stroke: 0.6,
  bed: 0.34,
  farBed: 0.55,
  edgeBed: 0.86,
} as const;

/** The seal: its radius, what the beat adds to it, and the air between it and the outline. */
export const SEAL = { map: 14, edge: 22, grow: 1.4, air: 4 } as const;

/** The edge of the screen: the air to it, half the length of the band, how far the city is past the edge when
 * the band has its full weight, and how long before its ends it begins to run out. */
export const EDGE = { air: 5, half: 190, takeover: 40, runOut: 80 } as const;

/** The middle of the upper edge belongs to the alert strips: half their room and how deep they hang, at 100 %. */
export const STRIPS = { half: 150, depth: 76 } as const;

/** The beat of the sign, ms, and how long it comes, changes and goes. */
export const BEAT = { coming: 1800, fighting: 1100 } as const;
export const TIMES = { in: DURATION.change, out: DURATION.quick } as const;

export const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
export const mix = (a: number, b: number, q: number): number => a + (b - a) * q;

/** A sign grows and shrinks less than the map does. */
export const signScale = (zoom: number): number => clamp(zoom ** 0.45, 0.8, 1.35);

/** How the sign stands now. */
export interface Pose {
  /** How much of it is there. */
  readonly there: number;
  /** 0: broken, they are coming; 1: whole, they are fighting. */
  readonly solid: number;
  /** The beat, 0 to 1. */
  readonly beat: number;
}

/** What a frame tells the clock. */
export interface Moment {
  readonly danger: CapitalDanger;
  /** The time of the picture, ms; it stands while the picture stands, and runs faster in a fast replay. */
  readonly now: number;
  /** The real time since the last frame, ms: the beat never runs faster than that. */
  readonly frameMs: number;
  /** The picture jumped (the first frame, a seek, a reconnect): the sign is there as it is, at once. */
  readonly jump: boolean;
  readonly reduced: boolean;
  /** A dev scene holds the beat here, 0 to 1. */
  readonly heldBeat?: number;
}

/** Where the sign is between coming and going, frame by frame. */
export class DangerClock {
  private danger: CapitalDanger = 'none';
  private last = 0;
  private there = 0;
  private solid = 0;
  /** Beats since the danger began. */
  private beats = 0;
  /** The change under way: how the sign stood when it began, and how old it is. */
  private from = { there: 0, solid: 0 };
  private age = Infinity;

  /** `null`: no sign. */
  step({ danger, now, frameMs, jump, reduced, heldBeat }: Moment): Pose | null {
    const gone = jump ? 0 : Math.max(0, now - this.last);
    this.last = now;
    if (danger !== this.danger) {
      this.from = { there: this.there, solid: this.solid };
      this.age = 0;
      if (this.there === 0 && danger !== 'none') {
        this.from.solid = danger === 'fighting' ? 1 : 0;
        this.beats = 0;
      }
      this.danger = danger;
    } else this.age += gone;
    if (jump || reduced) this.age = Infinity;
    if (danger === 'none') {
      this.there = this.from.there * (1 - clamp(this.age / TIMES.out));
    } else {
      const p = this.age === Infinity ? 1 : easeSettle(clamp(this.age / TIMES.in));
      this.there = mix(this.from.there, 1, p);
      this.solid = mix(this.from.solid, danger === 'fighting' ? 1 : 0, p);
      this.beats += Math.min(gone, frameMs) / BEAT[danger];
    }
    if (this.there <= 0) return null;
    const beat = reduced ? 0 : (heldBeat ?? 0.5 - 0.5 * Math.cos(2 * Math.PI * this.beats));
    return { there: this.there, solid: this.solid, beat };
  }
}

/** The seal at one place, or on its way to another: gone here, then there. */
export interface Seat {
  readonly at: Point;
  /** How much of it is there, 0 to 1. */
  readonly there: number;
}

/**
 * The place of the seal in the land, world units. It stands while nothing touches it; when a line-up, a
 * sign or a new way of the enemy comes too near, it shrinks away and grows at the best free place.
 */
export class SealSeat {
  private at: Point | null = null;
  private before: Point | null = null;
  private since = 0;
  private spots: readonly Point[] | null = null;

  reset(): void {
    this.at = this.before = this.spots = null;
  }

  /**
   * `spots`: the places it may take, the best first (the same list as long as the enemy comes by the same
   * ways). `free`: nothing stands at this place; `seen`: it is on the screen. `now`: the time of the
   * picture, ms; `still`: no movement (less motion, the picture stands).
   */
  step(
    spots: readonly Point[],
    free: (p: Point) => boolean,
    seen: (p: Point) => boolean,
    now: number,
    still: boolean,
  ): Seat | null {
    const { at } = this;
    if (at === null || spots !== this.spots || !seen(at) || !free(at)) {
      const next = spots.find((p) => seen(p) && free(p)) ?? spots.find(seen) ?? null;
      if (next?.x !== at?.x || next?.y !== at?.y) {
        // Off the screen it has nothing to leave.
        this.before = at !== null && seen(at) ? at : null;
        this.since = now;
        this.at = next;
      }
      this.spots = spots;
    }
    if (this.at === null) return null;
    const age = now - this.since;
    if (this.before === null || still || age < 0 || age >= TIMES.out + TIMES.in) {
      this.before = null;
      return { at: this.at, there: 1 };
    }
    return age < TIMES.out
      ? { at: this.before, there: 1 - age / TIMES.out }
      : { at: this.at, there: easeSettle((age - TIMES.out) / TIMES.in) };
  }
}

const touches = (b: Box, p: Point, r: number): boolean =>
  p.x > b.x0 - r && p.x < b.x1 + r && p.y > b.y0 - r && p.y < b.y1 + r;

/** Whether a disc of radius `r` at `p` touches none of the boxes. */
export const clearOf = (boxes: readonly Box[], p: Point, r: number): boolean =>
  !boxes.some((b) => touches(b, p, r));

/** The room of the alert strips on the screen `view`, drawn at the interface scale `scale`. */
export function stripsBox(view: Box, scale = 1): Box {
  const middle = (view.x0 + view.x1) / 2;
  return {
    x0: middle - STRIPS.half * scale,
    y0: view.y0,
    x1: middle + STRIPS.half * scale,
    y1: view.y0 + STRIPS.depth * scale,
  };
}

/** The band at the edge: the frame it runs along, the way along it to the seal, and the seal. */
export interface EdgePlace {
  readonly frame: Box;
  readonly u: number;
  readonly at: Point;
}

/** How far the seal steps aside for a city or a name, px; for the alert strips as far as it must. */
const ASIDE = 80;

/**
 * Where the band stands on the screen `view` when the capital is at `city` past its edge: where the way to it
 * leaves the screen, a little aside when the seal of radius `size` would cover a place or its name (`boxes`)
 * there, and always beside the alert strips.
 */
export function edgePlace(
  view: Box,
  city: Point,
  size: number,
  boxes: readonly Box[],
  scale = 1,
): EdgePlace {
  const frame = shrink(view, EDGE.air);
  const track = rectTrack(frame);
  const inner = shrink(view, size + 6);
  const strips = stripsBox(view, scale);
  const seat = (u: number): Point => {
    const { at } = track.point(u);
    return { x: clamp(at.x, inner.x0, inner.x1), y: clamp(at.y, inner.y0, inner.y1) };
  };
  const u = onRect(frame, exitOf(frame, city));
  const find = (most: number, keep: readonly Box[]): number | null => {
    for (let d = 0; d <= most; d += 2)
      for (const s of [u + d, u - d]) if (clearOf(keep, seat(s), size + 4)) return s;
    return null;
  };
  const found =
    find(ASIDE, [strips, ...boxes]) ??
    find((view.x1 - view.x0) / 2 + STRIPS.half * scale, [strips]) ??
    u;
  return { frame, u: found, at: seat(found) };
}

/** How full the band is at `s` between its ends `a` and `b`: it runs out like a swelled line. */
export const fullness = (s: number, a: number, b: number): number =>
  Math.sin((Math.PI / 2) * clamp(Math.min(s - a, b - s) / EDGE.runOut));
