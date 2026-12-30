/**
 * The layout of the chapter select, Charter (docs/design/ui-style.md, section 95): which of its
 * three forms a window gets, where the seals stand on the sheet of the large one, the road between
 * them, and the slab under the chosen seal and its chapter. Plain data and pure functions.
 */
import { easeTravel } from '../../theme/tokens.ts';
import type { CharterSeat } from '../../tutorial/progress.ts';

/** The road over the chapter; the list beside the chapter; the list with the chapter in it. */
export type CharterForm = 'road' | 'split' | 'list';

/** The form for a window of this size (without the legal line), in px of the interface scale. */
export function formFor(width: number, height: number): CharterForm {
  if (width >= 980 && height >= 552) return 'road';
  return width >= 620 && width > height * 1.05 ? 'split' : 'list';
}

/** A narrow window and the list beside the chapter have a low bar of their own. */
export function lowBar(width: number, form: CharterForm): boolean {
  return width < 700 || form === 'split';
}

/** The sheet of the large form, in its own coordinates; the page scales it as one drawing. */
export const SHEET = { width: 1126, height: 600 } as const;

/** The scale of the sheet in a window of this size, under the 72 px of the bar. */
export function sheetScale(width: number, height: number): number {
  return Math.min(
    1.4,
    (width - (width < 1100 ? 32 : 96)) / SHEET.width,
    (height - 72 - 28) / SHEET.height,
  );
}

/** The chapter below the road. */
export const PANEL = { x0: 40, x1: 880, y0: 216, y1: 560 } as const;
const NICHE = { half: 64, top: 38, right: 1086, above: 60, below: 86 } as const;

const ROAD_Y = 104;
const SIDE_X = 1006;
/** The start of the road, before the first seal. */
export const ROAD_START = [40, ROAD_Y] as const;
/** Where the Advanced road leaves the main one, after V. */
export const FORK = [718, ROAD_Y] as const;
/** The Advanced road goes over the top: under the seals it would run into the slab of the match. */
const OVER = 25;

/** The middle and the radius of each seal on the sheet. */
export const SEAT: Readonly<Record<CharterSeat, readonly [x: number, y: number, r: number]>> = {
  units: [104, ROAD_Y, 50],
  economy: [236, ROAD_Y, 50],
  building: [368, ROAD_Y, 50],
  attack: [500, ROAD_Y, 50],
  defence: [632, ROAD_Y, 50],
  match: [816, ROAD_Y, 54],
  'group-orders': [SIDE_X, 292, 42],
  'supply-distribution': [SIDE_X, 448, 42],
};

export const isAdvanced = (seat: CharterSeat): boolean => SEAT[seat][1] !== ROAD_Y;

/** A piece of the road and the seat it leads to. */
export interface RoadPiece {
  readonly to: CharterSeat;
  readonly d: string;
  /** The slab lies over it. */
  readonly under: boolean;
}

const along = (from: CharterSeat, to: CharterSeat): RoadPiece => ({
  to,
  d: `M${String(SEAT[from][0])} ${String(ROAD_Y)}H${String(SEAT[to][0])}`,
  under: false,
});

export const PIECES: readonly RoadPiece[] = [
  along('units', 'economy'),
  along('economy', 'building'),
  along('building', 'attack'),
  along('attack', 'defence'),
  along('defence', 'match'),
  {
    to: 'group-orders',
    d: `M${String(FORK[0])} ${String(ROAD_Y)}V${String(OVER)}H${String(SIDE_X)}V292`,
    under: true,
  },
  { to: 'supply-distribution', d: `M${String(SIDE_X)} 382V448`, under: false },
];

/**
 * The slab: the panel with a niche upwards round a seal of the road (`tx`, open by `th` 0..1) or a
 * niche to the right round an Advanced one (`ry`, open by `rh` 0..1).
 */
export interface Slab {
  readonly tx: number;
  readonly th: number;
  readonly ry: number;
  readonly rh: number;
}

/** The slab at rest under `seat`. A closed niche waits where it was (`from`). */
export function slabFor(seat: CharterSeat, from: Slab | null): Slab {
  const [x, y] = SEAT[seat];
  return isAdvanced(seat)
    ? { tx: from?.tx ?? SEAT.units[0], th: 0, ry: y, rh: 1 }
    : { tx: x, th: 1, ry: from?.ry ?? SEAT['group-orders'][1], rh: 0 };
}

/** The travel of the slab to another seal, ms. */
export const SLAB_MS = 450;

/** The slab `ms` after it set off from `from`: one arm goes in while the other comes out. */
export function slabAt(from: Slab, to: Slab, ms: number): Slab {
  const e = easeTravel(ms / SLAB_MS);
  if (e >= 1) return to;
  const mix = (a: number, b: number): number => a + (b - a) * e;
  // A niche that opens does it at its place, one that closes stays where it was.
  const place = (a: number, aOpen: number, b: number, bOpen: number): number =>
    bOpen === 0 ? a : aOpen > 0.02 ? mix(a, b) : b;
  return {
    tx: place(from.tx, from.th, to.tx, to.th),
    th: mix(from.th, to.th),
    ry: place(from.ry, from.rh, to.ry, to.rh),
    rh: mix(from.rh, to.rh),
  };
}

/** The outline of the slab, `inset` px in: one path of 12 points. */
export function slabPath(s: Slab, inset: number): string {
  const { x0, x1, y0, y1 } = PANEL;
  const i = inset;
  const ty = y0 - s.th * (y0 - NICHE.top);
  const rx = x1 + s.rh * (NICHE.right - x1);
  const points: readonly (readonly [number, number])[] = [
    [x0 + i, y0 + i],
    [s.tx - NICHE.half + i, y0 + i],
    [s.tx - NICHE.half + i, ty + i],
    [s.tx + NICHE.half - i, ty + i],
    [s.tx + NICHE.half - i, y0 + i],
    [x1 - i, y0 + i],
    [x1 - i, s.ry - NICHE.above + i],
    [rx - i, s.ry - NICHE.above + i],
    [rx - i, s.ry + NICHE.below - i],
    [x1 - i, s.ry + NICHE.below - i],
    [x1 - i, y1 - i],
    [x0 + i, y1 - i],
  ];
  return `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
}

/**
 * The opening of the way after a chapter was just done, ms after the screen came: ivory is pressed
 * on its seal, the road to the next one is drawn, its lock goes and the stone rises (after V the
 * first match first, the Advanced seals 120 and 180 ms later).
 */
export const RETURN = { press: 300, road: 620, opens: 1070 } as const;

/** When the seat number `i` of those that open begins. */
export function opensAt(i: number): number {
  return RETURN.opens + (i === 0 ? 0 : 60 + i * 60);
}
