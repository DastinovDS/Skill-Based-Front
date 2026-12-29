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
import { BUILD_WORK, BUILDING } from './style.ts';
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
    // Two at one end: the barracks by the name.
    const second = ends !== 'split' && kind === 'factory';
    return { dir, inner: dir * (near + (second ? BUILDING.slot + BUILDING.pairGap : 0)) };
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

/** The seat of `dir` on which a building of its usual size stands with its middle at `x`. */
function seatAt(kind: BuildingKind, dir: -1 | 1, x: number): BuildingSeat {
  return { dir, inner: x - standAt(kind, { dir, inner: 0 }, BUILDING.size).x };
}

/** The seats of the buildings `kinds` without a name: closed up under the city, one alone in its middle. */
export function closedSeats(
  kinds: readonly BuildingKind[],
): Readonly<Record<BuildingKind, BuildingSeat>> {
  if (kinds.length > 1) return buildingSeats(0, 'split');
  return { barracks: seatAt('barracks', -1, 0), factory: seatAt('factory', 1, 0) };
}

/** The seats on the way from `closed` (the name is hidden) to `open` (`share` 1: it shows). */
export function seatsBetween(
  closed: Readonly<Record<BuildingKind, BuildingSeat>>,
  open: Readonly<Record<BuildingKind, BuildingSeat>>,
  share: number,
): Readonly<Record<BuildingKind, BuildingSeat>> {
  if (share >= 1) return open;
  if (share <= 0) return closed;
  const seat = (kind: BuildingKind): BuildingSeat => {
    const from = standAt(kind, closed[kind], BUILDING.size).x;
    const to = standAt(kind, open[kind], BUILDING.size).x;
    return seatAt(kind, (share < 0.5 ? closed : open)[kind].dir, from + (to - from) * share);
  };
  return { barracks: seat('barracks'), factory: seat('factory') };
}

/** The charges the buildings of a city cost (0: not known). */
export type Costs = Readonly<Record<BuildingKind, number>>;

/** The store row of a city in the px of its yard: how far it reaches to each side, and its lower edge. */
export interface StoreRow {
  readonly reach: number;
  readonly foot: number;
}

/**
 * The charges of a build of `kind`: the middle of each lozenge in payment order, a row over the roof
 * (C "Hammer", ui-style 82). The row moves outward, a little, to keep some air to the store row of
 * its city; by a very short name (or none) it goes as far as it takes not to lie on it. Of two
 * buildings at one end, the outer one's row stays clear of the one the inner one's build has: two
 * builds never share a mark.
 */
export function chargeRow(
  kind: BuildingKind,
  seats: Readonly<Record<BuildingKind, BuildingSeat>>,
  costs: Costs,
  store: StoreRow,
): Point[] {
  const { pitch, over, arc, pad, clear } = BUILD_WORK.charges;
  const half = (which: BuildingKind): number => (pitch * costs[which]) / 2 + pad;
  /** The middle of the row from the middle of the name, outward. */
  const middle = (which: BuildingKind): number => {
    const seat = seats[which];
    const roof = standAt(which, seat, BUILD_WORK.size).x * seat.dir;
    const lack = clear.air - (roof - half(which) - store.reach);
    const level = store.foot > GROUND - over[which] - (pitch / 2 + pad);
    const least = level ? lack - clear.air + clear.apart : 0;
    const own = roof + Math.max(0, least, Math.min(clear.most, lack));
    if (which === 'barracks' || seats.barracks.dir !== seat.dir || costs.barracks === 0) return own;
    return Math.max(own, middle('barracks') + half('barracks') + clear.apart + half(which));
  };
  const x = seats[kind].dir * middle(kind);
  const out: Point[] = [];
  for (let j = 0; j < costs[kind]; j++) {
    const u = j - (costs[kind] - 1) / 2;
    out.push({ x: x + u * pitch, y: GROUND - over[kind] + u * u * arc });
  }
  return out;
}

/** Where the hammer hits a building at work whose middle is `at`: the barracks' roof, the factory's chimney or first tooth. */
export function strikeAt(kind: BuildingKind, seat: BuildingSeat, at: Point): Point {
  const k = BUILD_WORK.size / BUILDING.box;
  const spot =
    kind === 'barracks'
      ? { x: seat.dir * 4, y: -5.6 }
      : seat.dir > 0
        ? { x: 6.7, y: -10.4 }
        : { x: -5, y: -5.2 };
  return { x: at.x + spot.x * k, y: at.y + spot.y * k };
}
