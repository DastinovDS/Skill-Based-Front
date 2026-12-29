/**
 * Where the barracks and the factory of a city stand (#1065, C "Title", ui-style 79 and 82; mockup
 * `docs/design/mockups/build-by-name.html`): in the line of the city's name, the barracks before it
 * and the factory after it, at the name's size on screen at every zoom. Where two names on one line
 * leave room for one building or for none, a city takes both to its free end.
 *
 * Pure functions, no PixiJS. The only inputs are the places and the names of the cities (public and
 * static), never what stands there: nothing jumps when a build starts or ends. Everything is in CSS
 * px; a seat is measured from the middle of the top of the city's caption (`captionTop`), y down.
 */
import type { Point } from './camera.ts';
import { cornerBounds, solidCorners } from './cutPath.ts';
import { CAPTION } from './nameLayout.ts';
import { BUILDING } from './style.ts';
import { CUT_SOLIDS } from '../theme/cutIcons.ts';

export type BuildingKind = 'barracks' | 'factory';

export const BUILDING_KINDS: readonly BuildingKind[] = ['barracks', 'factory'];

/** The name of a city on screen: the middle of its line and its width, CSS px (0: no name is shown). */
export interface CityName {
  readonly x: number;
  readonly y: number;
  readonly width: number;
}

/** The ends of its name a city's buildings take: one at each (`split`), or both at one. */
export type Ends = 'split' | 'left' | 'right';

/** The order in which the ends are tried: the first of equal choices stays. */
const ENDS: readonly Ends[] = ['split', 'left', 'right'];

/** How many buildings stand at the `side` of a name with these ends. */
const standing = (ends: Ends, side: 'left' | 'right'): number =>
  ends === 'split' ? 1 : ends === side ? 2 : 0;

/** The width a building keeps at the end of a name: the gap and the building at work. */
const ROOM = BUILDING.gap + BUILDING.slot;

/** Two names on one line, `a` left of `b`, and the px between them (negative: they overlap). */
interface Gap {
  readonly a: number;
  readonly b: number;
  readonly free: number;
}

/** The px the buildings at the two inner ends of a gap lack. */
function lack(gap: Gap, a: Ends, b: Ends): number {
  const n = standing(a, 'right') + standing(b, 'left');
  return n === 0 ? 0 : Math.max(0, n * ROOM + 1 - gap.free);
}

/**
 * The ends each city's buildings take, by the place in `names` (`null`: not a city, or nothing is
 * known of it): one at each end by default; where the names on one line leave too little room, the
 * choice that lacks the fewest px, and of those the one that moves the fewest cities.
 */
export function chooseEnds(names: readonly (CityName | null)[]): Ends[] {
  const out: Ends[] = names.map(() => 'split');
  const gaps: Gap[] = [];
  const links: Gap[][] = names.map(() => []);
  names.forEach((p, a) => {
    names.forEach((q, b) => {
      if (p === null || q === null || a === b) return;
      if (q.x < p.x || (q.x === p.x && b < a) || Math.abs(q.y - p.y) > BUILDING.line) return;
      const free = q.x - q.width / 2 - (p.x + p.width / 2);
      // Room for two buildings at each inner end: the two cities do not meet whatever they choose.
      if (free > 4 * ROOM) return;
      const gap = { a, b, free };
      gaps.push(gap);
      links[a]?.push(gap);
      links[b]?.push(gap);
    });
  });
  const seen = new Set<number>();
  names.forEach((_, first) => {
    if (seen.has(first) || (links[first]?.length ?? 0) === 0) return;
    const group: number[] = [];
    const todo = [first];
    seen.add(first);
    for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
      group.push(id);
      for (const { a, b } of links[id] ?? []) {
        for (const next of [a, b]) {
          if (seen.has(next)) continue;
          seen.add(next);
          todo.push(next);
        }
      }
    }
    // From the right: of equal choices the city further left moves.
    group.sort((a, b) => (names[b]?.x ?? 0) - (names[a]?.x ?? 0) || b - a);
    settle(group, links, out);
  });
  return out;
}

/** The best ends of a group of cities whose names meet, written into `out`: a depth-first search with a bound. */
function settle(group: readonly number[], links: readonly (readonly Gap[])[], out: Ends[]): void {
  const picks = new Map<number, Ends>();
  let best = Infinity;
  const visit = (i: number, cost: number): void => {
    if (cost >= best) return;
    const id = group[i];
    if (id === undefined) {
      best = cost;
      for (const [city, ends] of picks) out[city] = ends;
      return;
    }
    for (const ends of ENDS) {
      let next = cost + (ends === 'split' ? 0 : 1);
      picks.set(id, ends);
      for (const gap of links[id] ?? []) {
        const a = picks.get(gap.a);
        const b = picks.get(gap.b);
        // A px that is missing outweighs any number of moved cities.
        if (a !== undefined && b !== undefined) next += lack(gap, a, b) * 100;
      }
      visit(i + 1, next);
      picks.delete(id);
    }
  };
  visit(0, 0);
}

/** The seat of one building of a city, CSS px from the middle of the top of the city's caption. */
export interface BuildingSeat {
  /** The end of the name it stands at: before it (-1) or after it (1). */
  readonly dir: -1 | 1;
  /** Its edge towards the name: it stays when the building grows. */
  readonly inner: number;
  /** Where the row of owed charges of its build begins (beyond every building of that end) and its height. */
  readonly row: Point;
}

/** The middle of the line of a name and the line the buildings stand on, below the top of the caption. */
export const NAME_MIDDLE = CAPTION.gapPx + BUILDING.nameMiddle;
const GROUND = NAME_MIDDLE + BUILDING.lift + (9 * BUILDING.size) / BUILDING.box;

/** The seats of the buildings of a city whose name is `width` px wide (0: none, they close up under the city). */
export function buildingSeats(
  width: number,
  ends: Ends,
): Readonly<Record<BuildingKind, BuildingSeat>> {
  const near = width / 2 + BUILDING.gap;
  const seat = (kind: BuildingKind): BuildingSeat => {
    const dir = ends === 'split' ? (kind === 'barracks' ? -1 : 1) : ends === 'left' ? -1 : 1;
    const second = near + BUILDING.slot + BUILDING.pairGap;
    // Two at one end: the barracks by the name, and their rows of charges one over the other.
    const last = ends === 'split' ? near : second;
    const shift =
      ends === 'split' ? 0 : kind === 'barracks' ? -BUILDING.row.apart : BUILDING.row.apart;
    return {
      dir,
      inner: dir * (kind === 'factory' ? last : near),
      row: { x: dir * (last + BUILDING.row.from), y: GROUND - BUILDING.row.over + shift },
    };
  };
  return { barracks: seat('barracks'), factory: seat('factory') };
}

const SOLID = {
  barracks: cornerBounds(solidCorners(CUT_SOLIDS.barracks ?? '')),
  factory: cornerBounds(solidCorners(CUT_SOLIDS.factory ?? '')),
} as const;

/**
 * The middle of the icon's box when a building of `size` px stands on `seat`: a larger one (a build at
 * work) grows outward and up, its inner edge and its ground line stay.
 */
export function standAt(kind: BuildingKind, seat: BuildingSeat, size: number): Point {
  const k = size / BUILDING.box;
  const { x, y, width, height } = SOLID[kind];
  const edge = BUILDING.edge;
  return {
    x: seat.dir > 0 ? seat.inner + (edge - x) * k : seat.inner - (x + width + edge) * k,
    y: GROUND - (y + height) * k,
  };
}

/** The owed charges of a build of `cost` charges: the middle of each lozenge, outward from the building, in payment order. */
export function owedRow(seat: BuildingSeat, cost: number): Point[] {
  const slots: Point[] = [];
  for (let j = 0; j < Math.floor(cost); j++) {
    slots.push({ x: seat.row.x + seat.dir * j * BUILDING.row.pitch, y: seat.row.y });
  }
  return slots;
}
