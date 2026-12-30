import { describe, expect, it } from 'vitest';
import { BUNDLED_MAPS } from '../map/bundledMaps.ts';
import type { MapFile } from '../protocol.gen.ts';
import { cityRadius } from './cityLayout.ts';
import { edgeLines, laurelAt, shieldAt, starAt } from './placeLayout.ts';
import { footprint, type Box } from './recruitLayout.ts';
import { PROVINCE } from './style.ts';
import { WISH, findSeat, type Ground } from './recruitSeats.ts';

const POOL = ['crossroads', 'highway', 'narrows', 'ridge'].map(
  (name) => BUNDLED_MAPS.find((m) => m.meta.name === name) as MapFile,
);
/** `capacity.by_kind` of `mvp-7`. */
const CAPACITY = { capital: 10, city_large: 8, city_medium: 6, city_small: 4 } as const;

const groundOf = (map: MapFile): Ground => ({
  map,
  radiusOf: (id) => {
    const kind = map.nodes[id]?.kind ?? 'province';
    return kind === 'province' ? PROVINCE.radius : cityRadius(CAPACITY[kind]);
  },
  nameWidth: (id) => (map.nodes[id]?.name.length ?? 0) * 7,
});
const cities = POOL.flatMap((map) => {
  const ground = groundOf(map);
  return map.nodes
    .filter((n) => n.kind !== 'province')
    .map((node) => ({ map, ground, node, seat: findSeat(ground, node.id) }));
});
/** How deep a disc of `r` at (`x`, `y`) reaches into a box. */
const into = (b: Box, x: number, y: number, r: number): number =>
  r - Math.hypot(x - Math.min(b.x1, Math.max(b.x0, x)), y - Math.min(b.y1, Math.max(b.y0, y)));

describe('the seat of the recruit stack (#1084, ui-style 87)', () => {
  it('is above the city where nothing is in the way, for most cities of the pool', () => {
    expect(cities).toHaveLength(94);
    const near = cities.filter((c) => Math.abs(c.seat.angle - WISH) <= Math.PI / 12);
    expect(near.length).toBeGreaterThan(94 / 2);
  });

  it('keeps clear of the laurel, the star and the shield of its city at every zoom', () => {
    for (const { map, ground, node, seat } of cities)
      for (const zoom of [0.6, 1, 1.7]) {
        const r = ground.radiusOf(node.id);
        const { outer } = edgeLines({ kind: 'city', side: 'own', radius: r }, zoom);
        const sign =
          node.capital_of !== null ? starAt(r, zoom) : node.vp > 0 ? laurelAt(r, zoom) : null;
        const signs = [shieldAt(r, zoom), ...(sign === null ? [] : [sign])];
        for (const box of footprint(seat, outer, zoom).full)
          for (const s of signs)
            expect(
              into(box, s.x, s.y, s.size),
              `${map.meta.name} ${node.name} at ${String(zoom)}`,
            ).toBeLessThan(3);
      }
  });

  it('stays on the map', () => {
    for (const { map, ground, node, seat } of cities)
      for (const zoom of [0.6, 1, 1.7]) {
        const { outer } = edgeLines(
          { kind: 'city', side: 'own', radius: ground.radiusOf(node.id) },
          zoom,
        );
        for (const b of footprint(seat, outer, zoom).full) {
          const where = `${map.meta.name} ${node.name} at ${String(zoom)}`;
          expect(node.y * zoom + b.y0, where).toBeGreaterThan(-3);
          expect(node.x * zoom + b.x0, where).toBeGreaterThan(-3);
          expect(node.x * zoom + b.x1, where).toBeLessThan(map.meta.width * zoom + 3);
        }
      }
  });

  it('is the same every time: a function of the map alone', () => {
    const { ground, node, seat } = cities[0] ?? {};
    if (ground === undefined || node === undefined) throw new Error('no city');
    expect(findSeat(ground, node.id)).toEqual(seat);
  });

  it('moves along the edge when the city stands at the upper end of the map', () => {
    const map = POOL[0] as MapFile;
    const top = {
      ...map,
      nodes: map.nodes.map((n) => (n.id === 0 ? { ...n, y: 40 } : n)),
      edges: [],
    };
    const { angle } = findSeat(groundOf(top), 0);
    expect(Math.abs(angle - WISH)).toBeGreaterThan(Math.PI / 6);
  });
});
