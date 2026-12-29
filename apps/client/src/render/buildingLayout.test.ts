import { describe, expect, it } from 'vitest';
import {
  buildingSeats,
  chargeRow,
  chooseEnds,
  closedSeats,
  seatsBetween,
  standAt,
  type BuildingKind,
  type BuildingSeat,
  type CityName,
  type Ends,
} from './buildingLayout.ts';
import { BUILDING } from './style.ts';

// The expected values are those of ui-style 79 and 82 and of the accepted mockup (build-by-name.html):
// the barracks before the name, the factory after it, 20 px, 4 px off the name; a building at work
// keeps 25 px. One building needs 29 px between two names, two need 58.

/** Names 80 px wide on one line, with the given px free between each and the next. */
function line(...free: number[]): CityName[] {
  const out: CityName[] = [{ x: 0, y: 0, width: 80 }];
  for (const px of free) out.push({ x: (out.at(-1)?.x ?? 0) + 80 + px, y: 0, width: 80 });
  return out;
}

const moved = (ends: readonly Ends[]): number => ends.filter((e) => e !== 'split').length;

describe('chooseEnds: which ends of its name a city takes (ui-style 82)', () => {
  it('puts one building at each end by default', () => {
    expect(chooseEnds(line(200))).toEqual(['split', 'split']);
    expect(chooseEnds(line(60))).toEqual(['split', 'split']);
    expect(chooseEnds([])).toEqual([]);
  });

  it('moves one of two cities to its free end where there is room for one building', () => {
    // North Outpost and Millpond on crossroads at the fit zoom: 33 px between the names.
    expect(chooseEnds(line(33))).toEqual(['left', 'split']);
  });

  it('moves both to their free ends where there is room for none', () => {
    // Checkpoint and Milepost on highway at the fit zoom: 28 px between the names.
    expect(chooseEnds(line(28))).toEqual(['left', 'right']);
    // Names that touch leave no room either.
    expect(chooseEnds(line(-1))).toEqual(['left', 'right']);
  });

  it('moves the fewest cities of a row', () => {
    // Room for one building on both sides of the middle city: its two neighbours give way.
    expect(chooseEnds(line(40, 40))).toEqual(['left', 'split', 'right']);
    // A tight gap beside a wide one: one city moves, and of equal choices the one further left
    // (three buildings need 87 px, there are 100).
    expect(chooseEnds(line(40, 100))).toEqual(['left', 'split', 'split']);
    expect(chooseEnds(line(100, 40))).toEqual(['split', 'left', 'split']);
  });

  it('never moves a city into a place its neighbour leaves too small', () => {
    // The left city has no room on its left for two, so the right one gives way.
    expect(chooseEnds(line(60, 40, 200))).toEqual(['split', 'split', 'right', 'split']);
  });

  it('looks only at names on one line, and only at cities', () => {
    const [a, b] = line(28);
    if (a === undefined || b === undefined) throw new Error('two names');
    expect(chooseEnds([a, { ...b, y: BUILDING.line }])).toEqual(['left', 'right']);
    expect(chooseEnds([a, { ...b, y: BUILDING.line + 1 }])).toEqual(['split', 'split']);
    expect(chooseEnds([a, null])).toEqual(['split', 'split']);
  });

  it('leaves the cities inside a crowded row alone', () => {
    // Ten cities with room for one building in every gap: only the two outer ones have a free end.
    const row = chooseEnds(line(...Array.from({ length: 9 }, () => 40)));
    expect(moved(row)).toBe(2);
    expect([row[0], row[9]]).toEqual(['left', 'right']);
  });
});

describe('buildingSeats and standAt: the seat of each building of a city', () => {
  /** The left and the right edge of the solid of a building of `size` px (the art, ui-style 79). */
  const edges = (kind: 'barracks' | 'factory', x: number, size: number): [number, number] => {
    const k = size / 26;
    return kind === 'barracks' ? [x - 9 * k, x + 9 * k] : [x - 10 * k, x + 8.5 * k];
  };

  it('stands the barracks before the name and the factory after it, 4 px and the casing off', () => {
    const seats = buildingSeats(80, 'split');
    const b = standAt('barracks', seats.barracks, 20);
    const f = standAt('factory', seats.factory, 20);
    expect(edges('barracks', b.x, 20)[1]).toBeCloseTo(-40 - 4 - (1.6 * 20) / 26, 9);
    expect(edges('factory', f.x, 20)[0]).toBeCloseTo(40 + 4 + (1.6 * 20) / 26, 9);
    // Both on one ground line, in the line of the name.
    expect(b.y).toBe(f.y);
    expect(b.y).toBeCloseTo(2 + 7.7 - 1.2, 9);
  });

  it('grows a building at work outward and up: its inner edge and its ground line stay', () => {
    for (const ends of ['split', 'left', 'right'] as const) {
      const seats = buildingSeats(80, ends);
      for (const kind of ['barracks', 'factory'] as const) {
        const seat = seats[kind];
        const rest = standAt(kind, seat, 20);
        const work = standAt(kind, seat, 25);
        expect(work.y + (9 * 25) / 26).toBeCloseTo(rest.y + (9 * 20) / 26, 9);
        // The clearance is the casing, which grows with the building by a fraction of a px.
        const inner = seat.dir > 0 ? 0 : 1;
        const off = edges(kind, work.x, 25)[inner] - edges(kind, rest.x, 20)[inner];
        expect(Math.abs(off)).toBeCloseTo((1.6 * 5) / 26, 9);
      }
    }
  });

  it('stands both at one end side by side, the barracks by the name', () => {
    for (const [ends, dir] of [
      ['left', -1],
      ['right', 1],
    ] as const) {
      const seats = buildingSeats(80, ends);
      expect(seats.barracks).toMatchObject({ dir, inner: dir * 44 });
      expect(seats.factory).toMatchObject({ dir, inner: dir * (44 + 25 + 2) });
    }
  });

  it('closes up under the city when there is no name (#1107)', () => {
    const seats = buildingSeats(0, 'split');
    const b = edges('barracks', standAt('barracks', seats.barracks, 20).x, 20);
    const f = edges('factory', standAt('factory', seats.factory, 20).x, 20);
    expect(b[1]).toBeLessThan(0);
    expect(f[0]).toBeGreaterThan(0);
    expect(f[0] - b[1]).toBeLessThan(12);
  });
});

describe('chargeRow: the owed charges over the roof (ui-style 82, C "Hammer")', () => {
  /** The prices of mvp-7. */
  const costs = { barracks: 3, factory: 4 };
  /** A store row `reach` px to each side; `level` with the charges, or higher up the map (near zoom). */
  const store = (reach: number, level = true): { reach: number; foot: number } => ({
    reach,
    foot: level ? 4 : -40,
  });
  /** Half a lozenge with its casing, px across its corners. */
  const half = ((6 + 2.6) * Math.SQRT2) / 2;
  const span = (row: readonly { x: number }[]): [number, number] => {
    const xs = row.map((p) => p.x);
    return [Math.min(...xs) - half, Math.max(...xs) + half];
  };

  it('hangs one lozenge a charge over the middle of the building, clear of its roof', () => {
    const seats = buildingSeats(120, 'split');
    for (const kind of ['barracks', 'factory'] as const) {
      const row = chargeRow(kind, seats, costs, store(14));
      const at = standAt(kind, seats[kind], 25);
      expect(row).toHaveLength(costs[kind]);
      const [x0, x1] = span(row);
      expect((x0 + x1) / 2).toBeCloseTo(at.x, 6);
      // The flag of the barracks ends 12.6 units over the middle, the chimney of the factory 10.
      const roof = at.y - ((kind === 'barracks' ? 12.6 : 10) * 25) / 26;
      const middle = row[Math.floor((costs[kind] - 1) / 2)];
      expect((middle?.y ?? 0) + 6 / Math.SQRT2).toBeLessThan(roof);
      // In payment order, left to right.
      expect(row.map((p) => p.x)).toEqual([...row.map((p) => p.x)].sort((a, b) => a - b));
    }
    expect(chargeRow('factory', seats, { barracks: 3, factory: 0 }, store(14))).toEqual([]);
  });

  it('moves outward, never over the name, where the store row of the city is wide', () => {
    const seats = buildingSeats(40, 'split');
    const near = span(chargeRow('barracks', seats, costs, store(28, false)));
    const free = span(chargeRow('barracks', seats, costs, store(0)));
    expect(near[1]).toBeLessThan(free[1]);
    expect(near[1]).toBeGreaterThanOrEqual(free[1] - 11);
  });

  it('never lies on the store row at its level, even by a city without a name', () => {
    for (const width of [0, 14, 28, 60])
      for (const reach of [7, 12, 16, 24]) {
        const seats = buildingSeats(width, 'split');
        const b = span(chargeRow('barracks', seats, costs, store(reach)));
        const f = span(chargeRow('factory', seats, costs, store(reach)));
        expect(b[1], `${String(width)} ${String(reach)}`).toBeLessThan(-reach);
        expect(f[0], `${String(width)} ${String(reach)}`).toBeGreaterThan(reach);
      }
  });

  it('never shares a mark between two builds of one city', () => {
    for (const width of [0, 20, 60, 120])
      for (const reach of [0, 7, 15, 30])
        for (const ends of ['split', 'left', 'right'] as const) {
          const seats = buildingSeats(width, ends);
          const b = span(chargeRow('barracks', seats, costs, store(reach)));
          const f = span(chargeRow('factory', seats, costs, store(reach)));
          const gap = b[0] < f[0] ? f[0] - b[1] : b[0] - f[1];
          expect(gap, `${String(width)} ${ends} ${String(reach)}`).toBeGreaterThan(0);
        }
  });
});

describe('the buildings of a city whose name is hidden (`City names` off, #1107)', () => {
  const x = (kind: BuildingKind, seat: BuildingSeat): number =>
    standAt(kind, seat, BUILDING.size).x;

  it('stand under the city: one alone in the middle, two side by side round it', () => {
    expect(x('barracks', closedSeats(['barracks']).barracks)).toBeCloseTo(0, 6);
    expect(x('factory', closedSeats(['factory']).factory)).toBeCloseTo(0, 6);
    const both = closedSeats(['barracks', 'factory']);
    expect(x('barracks', both.barracks)).toBeLessThan(0);
    expect(x('factory', both.factory)).toBeGreaterThan(0);
  });

  it('close up while the name fades, on a straight way', () => {
    const closed = closedSeats(['barracks']);
    const open = buildingSeats(80, 'split');
    const at = (share: number): number => x('barracks', seatsBetween(closed, open, share).barracks);
    expect(at(1)).toBeCloseTo(x('barracks', open.barracks), 6);
    expect(at(0)).toBeCloseTo(0, 6);
    expect(at(0.5)).toBeCloseTo(at(1) / 2, 6);
    expect(at(0.75)).toBeCloseTo(at(1) * 0.75, 6);
  });
});
