/** The large form of the chapter select: where the seals sit on the sheet, the road, and the slab under the chosen one. */
import type { CharterSeat } from '@client/tutorial/progress.ts';

export const SHEET = { width: 1126, height: 600 } as const;
/** The chapter below the road. */
export const PANEL = { x0: 40, x1: 880, y0: 216, y1: 560 } as const;
const NICHE = { half: 64, top: 38, right: 1086, above: 60, below: 86 } as const;

export const SEAT: Readonly<Partial<Record<CharterSeat, readonly [number, number, number]>>> = {
  units: [104, 104, 50], economy: [236, 104, 50], building: [368, 104, 50], attack: [500, 104, 50], defence: [632, 104, 50],
  match: [816, 104, 54], 'group-orders': [1006, 292, 42], 'supply-distribution': [1006, 448, 42],
};
export const FORK = [718, 104] as const;
/** The Advanced road goes over the top: under the seals it would run into the slab of the first match. */
const OVER = 25;

/** The pieces of the road and the seat each one leads to. `under`: the slab lies over it. */
export const PIECES: readonly { to: CharterSeat; d: string; under?: boolean }[] = [
  { to: 'economy', d: 'M104 104H236' }, { to: 'building', d: 'M236 104H368' }, { to: 'attack', d: 'M368 104H500' },
  { to: 'defence', d: 'M500 104H632' }, { to: 'match', d: 'M632 104H816' },
  { to: 'group-orders', d: `M718 104V${String(OVER)}H1006V292`, under: true },
  { to: 'supply-distribution', d: 'M1006 382V448' },
];

/** The slab: the panel, a niche upwards round a seat of the road, a niche to the right round an Advanced one (0..1 open). */
export interface Slab { tx: number; th: number; ry: number; rh: number }

export function slabFor(seat: CharterSeat, from: Slab | null): Slab {
  const [x, y] = SEAT[seat] ?? [0, 0];
  return y === 104
    ? { tx: x, th: 1, ry: from?.ry ?? 292, rh: 0 }
    : { tx: from?.tx ?? 104, th: 0, ry: y, rh: 1 };
}

export function slabPath(s: Slab, i: number): string {
  const { x0, x1, y0, y1 } = PANEL;
  const ty = y0 - s.th * (y0 - NICHE.top);
  const rx = x1 + s.rh * (NICHE.right - x1);
  const p: [number, number][] = [
    [x0 + i, y0 + i], [s.tx - NICHE.half + i, y0 + i], [s.tx - NICHE.half + i, ty + i], [s.tx + NICHE.half - i, ty + i],
    [s.tx + NICHE.half - i, y0 + i], [x1 - i, y0 + i], [x1 - i, s.ry - NICHE.above + i], [rx - i, s.ry - NICHE.above + i],
    [rx - i, s.ry + NICHE.below - i], [x1 - i, s.ry + NICHE.below - i], [x1 - i, y1 - i], [x0 + i, y1 - i],
  ];
  return `M${p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`;
}

/** Two plates: the panel and a plate of its own round the seat. */
export function twinPath(seat: CharterSeat, i: number, dx = 0, dy = 0): string {
  const { x0, x1, y0, y1 } = PANEL;
  const [x, y, R] = SEAT[seat] ?? [0, 0, 0];
  const w = R < 50 ? 78 : 62;
  const box = (a: number, b: number, c: number, d: number): string =>
    `M${String(a + i)} ${String(b + i)}H${String(c - i)}V${String(d - i)}H${String(a + i)}Z`;
  return box(x0, y0, x1, y1) + box(x + dx - w, y + dy - 66, x + dx + w, y + dy + (R < 50 ? 88 : 98));
}
