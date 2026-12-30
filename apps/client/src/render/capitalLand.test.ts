import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MapFile } from '../protocol.gen.ts';
import type { GeoFile } from '../map/geography.ts';
import { capitalLandOf, nearestOn, ringOf, ringPart, ringPoint } from './capitalLand.ts';
import { INSET, SEAL } from './capitalLayout.ts';
import { holds } from './capitalTrack.ts';
import { territoryOf } from './territory.ts';
import type { Point } from './camera.ts';

const MAPS = join(import.meta.dirname, '../../../../maps');
const read = (path: string): unknown => JSON.parse(readFileSync(join(MAPS, path), 'utf8'));

/** Both capitals of the pool and of the generated maps, with their lands. */
const lands = [
  ...['crossroads', 'highway', 'narrows', 'ridge'].map((name) => ({ name, dir: '' })),
  ...readdirSync(join(MAPS, 'gen'))
    .filter((file) => file.endsWith('.json'))
    .map((file) => ({ name: file.replace('.json', ''), dir: 'gen/' })),
].flatMap(({ name, dir }) => {
  const map = read(`${dir}${name}.json`) as MapFile;
  const geo = readdirSync(join(MAPS, `${dir}geo`)).includes(`${name}.json`)
    ? (read(`${dir}geo/${name}.json`) as GeoFile)
    : null;
  const territory = territoryOf(map, geo);
  return map.nodes
    .filter((n) => n.capital_of !== null)
    .map(({ id }) => ({
      name: `${name} ${String(id)}`,
      cell: territory.cells[id] as readonly Point[],
      land: capitalLandOf(map, id, territory),
    }));
});

const toBorder = (cell: readonly Point[], p: Point): number => {
  const ring = ringOf(cell);
  const { at } = ringPoint(ring, nearestOn(ring, p));
  return Math.hypot(at.x - p.x, at.y - p.y);
};

describe.each(lands)('the land of a capital: $name', ({ cell, land }) => {
  // ui-style 89: the outline runs 18 world units inside the border.
  it('has a line 18 units inside its border, all the way round', () => {
    const rings = land.line(INSET);
    expect(rings.length).toBeGreaterThan(0);
    for (const { pts } of rings)
      for (const p of pts) {
        expect(holds(cell, p)).toBe(true);
        expect(toBorder(cell, p)).toBeGreaterThan(INSET - 3);
        expect(toBorder(cell, p)).toBeLessThan(INSET + 5);
      }
  });

  it('runs clockwise on the screen, so the strokes point into the land', () => {
    for (const ring of land.line(INSET))
      for (let s = 0; s < ring.length; s += ring.length / 40) {
        const { at, dir } = ringPoint(ring, s);
        expect(holds(ring.pts, { x: at.x - dir.y, y: at.y + dir.x })).toBe(true);
      }
  });

  it('offers the seal places in the land, off the city', () => {
    const [best] = land.spots(INSET + 5, []);
    if (best === undefined) throw new Error('no place');
    expect(toBorder(cell, best)).toBeGreaterThan(SEAL.map);
    expect(Math.hypot(best.x - land.city.x, best.y - land.city.y)).toBeGreaterThan(40);
  });
});

describe('the best place of the seal', () => {
  const { land } = lands.find(({ name }) => name.startsWith('ridge')) as (typeof lands)[number];
  const wayTo = (p: Point): number => Math.atan2(p.y - land.city.y, p.x - land.city.x);

  // Section 92: above the city, and far from every way the enemy comes by.
  it('is above the city when nobody comes, and turns away from the enemy', () => {
    const quiet = land.spots(INSET, [])[0] as Point;
    expect(quiet.y).toBeLessThan(land.city.y);
    const way = wayTo(quiet);
    const away = land.spots(INSET, [way])[0] as Point;
    const turn = Math.abs(Math.atan2(Math.sin(wayTo(away) - way), Math.cos(wayTo(away) - way)));
    const far = Math.hypot(away.x - land.city.x, away.y - land.city.y);
    expect(turn > Math.PI / 2 || Math.sin(turn) * far > 60).toBe(true);
  });

  it('is the same list as long as the enemy comes by the same ways', () => {
    expect(land.spots(INSET, [1, 2])).toBe(land.spots(INSET, [1, 2]));
  });
});

describe('a ring', () => {
  const square = ringOf([
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ]);

  it('is walked by the way along it, round and round', () => {
    expect(square.length).toBe(40);
    expect(ringPoint(square, 15)).toEqual({ at: { x: 10, y: 5 }, dir: { x: 0, y: 1 } });
    expect(ringPoint(square, -5).at).toEqual({ x: 0, y: 5 });
    expect(ringPart(square, 35, 45)).toEqual([
      { x: 0, y: 5 },
      { x: 0, y: 0 },
      { x: 5, y: 0 },
    ]);
  });

  it('finds the way along it to the point nearest to another one', () => {
    expect(nearestOn(square, { x: 14, y: 3 })).toBe(13);
  });
});
