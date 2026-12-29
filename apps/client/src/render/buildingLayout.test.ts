import { describe, expect, it } from 'vitest';
import {
  buildingSeats,
  chooseEnds,
  owedRow,
  standAt,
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

describe('owedRow: the charges a build owes', () => {
  it('runs outward from the building, one lozenge a charge', () => {
    const seats = buildingSeats(80, 'split');
    const row = owedRow(seats.barracks, 3);
    expect(row).toHaveLength(3);
    expect(row.map((p) => p.x)).toEqual([...row.map((p) => p.x)].sort((a, b) => b - a));
    // Clear of the building at work beside it.
    const work = standAt('barracks', seats.barracks, 25).x - (9 * 25) / 26;
    expect(row[0]?.x).toBeLessThan(work - 4);
    expect(owedRow(seats.factory, 0)).toEqual([]);
  });

  it('keeps two builds at one end apart: beyond both buildings, one row over the other', () => {
    const seats = buildingSeats(80, 'left');
    const outer = standAt('factory', seats.factory, 25).x - (10 * 25) / 26;
    const [b, f] = [owedRow(seats.barracks, 3), owedRow(seats.factory, 4)];
    for (const p of [...b, ...f]) expect(p.x).toBeLessThan(outer - 4);
    expect((f[0]?.y ?? 0) - (b[0]?.y ?? 0)).toBe(12);
  });
});
