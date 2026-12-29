import { describe, expect, it } from 'vitest';
import { Drill } from './lineDrill.ts';
import {
  INNER,
  LINE,
  OUTER,
  findField,
  footprint,
  lineScale,
  rescale,
  standAt,
  type Block,
  type Field,
  type GroundPlan,
} from './lineGround.ts';
import { WATER } from './lineLand.ts';

const HOME = 7;
const ORIGIN = { x: 500, y: 400 };
const base: Field = {
  axis: 0,
  ring: 34,
  k: 1.08,
  push: 0,
  slide: 0,
  depth: [0, 0],
  marks: [false, false],
};
const ranks = (n: number) => {
  const drill = new Drill<{ id: number }>(() => true);
  drill.join(Array.from({ length: n }, (_, id) => ({ id })));
  return drill.ground;
};
const plan = (more: Partial<GroundPlan> = {}): GroundPlan => ({
  origin: ORIGIN,
  base,
  places: [ranks(4), ranks(5)],
  away: null,
  blocks: [],
  land: () => HOME,
  homes: new Set([HOME]),
  zoom: 1,
  before: null,
  ...more,
});
/** The px of the feet of `f` over `block`. */
const covered = (p: GroundPlan, f: Field, block: Block): number =>
  footprint(f, p.places).reduce((sum, at) => {
    const [x, y] = [at.x + p.origin.x, at.y + p.origin.y];
    const dx = Math.min(x + at.half, block.x1) - Math.max(x - at.half, block.x0);
    const dy = Math.min(y + at.half, block.y1) - Math.max(y - at.half, block.y0);
    return sum + Math.max(0, dx) * Math.max(0, dy);
  }, 0);

// ui-style 85: the line-up stands across its road in front of the city, and gives way.
describe('the ground of a line-up', () => {
  it('stands across the road, both sides facing each other, off the edge of the city', () => {
    const f = findField(plan());
    expect(f).toEqual(base);
    const slot = { x: 0, row: 0, up: false, back: false };
    const [a, b] = [standAt(f, INNER, slot), standAt(f, OUTER, slot)];
    expect(b.x - a.x).toBeCloseTo(LINE.gap * f.k);
    expect(a.y).toBeCloseTo(0);
    // A unit that has fallen back still stands outside the edge of the city.
    expect(standAt(f, INNER, { ...slot, back: true }).x - 10 * f.k).toBeGreaterThan(f.ring);
  });

  it('falls back away from the enemy and steps towards it', () => {
    const slot = { x: 1, row: 0, up: false, back: false };
    for (const [side, dir] of [
      [INNER, -1],
      [OUTER, 1],
    ] as const) {
      const at = standAt(base, side, slot).x;
      expect((standAt(base, side, { ...slot, back: true }).x - at) * dir).toBeCloseTo(
        LINE.fall * base.k,
      );
      expect((standAt(base, side, { ...slot, up: true }).x - at) * dir).toBeCloseTo(
        -LINE.step * base.k,
      );
    }
  });

  it('gives way to a name, a sign, a city and an order: a turn of at most 55 degrees', () => {
    const p0 = plan();
    const where = footprint(base, p0.places)[0] ?? ORIGIN;
    const name: Block = {
      x0: ORIGIN.x + where.x - 30,
      y0: ORIGIN.y + where.y - 10,
      x1: ORIGIN.x + where.x + 30,
      y1: ORIGIN.y + where.y + 10,
      w: 3,
    };
    const p = plan({ blocks: [name] });
    const f = findField(p);
    expect(covered(p, base, name)).toBeGreaterThan(0);
    expect(covered(p, f, name)).toBe(0);
    expect(Math.abs(f.axis - base.axis)).toBeLessThanOrEqual((55 * Math.PI) / 180 + 1e-9);
  });

  it('keeps its feet out of the water and off the land of others', () => {
    // Water below the road.
    const wet = plan({ land: (_, y) => (y > ORIGIN.y + 25 ? WATER : HOME) });
    const f = findField(wet);
    const depth = (g: Field): number =>
      footprint(g, wet.places).filter((at) => at.y + 6 * g.k > 25).length;
    expect(depth(f)).toBeLessThan(depth(base));
  });

  it('on a road moves along the road only and never turns', () => {
    const road = { ...base, ring: 0, axis: 0.6 };
    const block: Block = { x0: 470, y0: 370, x1: 530, y1: 430, w: 3 };
    const p = plan({ base: road, away: 1, blocks: [block] });
    const f = findField(p);
    expect(f.axis).toBe(road.axis);
    expect(covered(p, f, block)).toBeLessThan(covered(p, road, block));
  });

  it('stays where it stands when a group arrives and nothing has changed much', () => {
    const before = { ...base, axis: 0.35, push: 7 };
    const f = findField(plan({ before, places: [ranks(4), ranks(9)] }));
    expect(f).toMatchObject({ axis: before.axis, push: before.push });
  });

  it('keeps its place at another zoom, in the lengths of that zoom', () => {
    const f = { ...base, axis: 0.5, push: 14, slide: -9 };
    const far = rescale(f, 20, lineScale(0.8));
    expect(far.axis).toBe(f.axis);
    expect(far.push / far.k).toBeCloseTo(f.push / f.k);
    expect(far.slide / far.k).toBeCloseTo(f.slide / f.k);
  });
});
