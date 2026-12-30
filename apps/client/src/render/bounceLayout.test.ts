import { describe, expect, it } from 'vitest';
import {
  bounceAir,
  bounceClear,
  bouncePath,
  bouncePoint,
  bounceRadius,
  bounceShape,
  bounceStrength,
  higherSide,
  type PlaceBeside,
} from './bounceLayout.ts';

// ui-style 98.3, the owner's words: it fades gradually with time, no even colour for n seconds, no quick end.
describe('bounceStrength', () => {
  const way = Array.from({ length: 101 }, (_, i) => bounceStrength(100, 100 - i, 0));

  it('is whole at the turn and nothing at the end', () => {
    expect(way[0]).toBe(1);
    expect(way[100]).toBe(0);
    expect(bounceStrength(100, 5, 10)).toBe(0);
  });

  it('loses strength at every step, never more than one and a half times the even pace', () => {
    way.slice(1).forEach((s, i) => {
      const lost = (way[i] ?? 0) - s;
      expect(lost).toBeGreaterThan(0);
      expect(lost).toBeLessThanOrEqual(0.015 + 1e-9);
    });
  });

  it('is still well read a third of the way home and has two thirds left in the middle', () => {
    expect(way[33]).toBeGreaterThan(0.8);
    expect(way[50]).toBeCloseTo(0.65, 1);
  });

  it('is nothing where there is no way to fade on', () => {
    expect(bounceStrength(30, 30, 40)).toBe(0);
  });
});

describe('the arrow', () => {
  it('runs from under the helmet over the side of the city and ends towards home', () => {
    const r = bounceRadius(30);
    const path = bouncePath(r);
    expect(r).toBe(18);
    expect(path.every((p) => Math.hypot(p.x, p.y) >= r - 1e-6)).toBe(true);
    expect(Math.min(...path.map((p) => p.x))).toBeCloseTo(-r, 1);
    expect(path[0]?.y).toBeLessThan(0);
    expect(path.at(-1)).toEqual({ x: 0.4 * r, y: r });
  });

  it('grows in 0.6 s, the blow as it passes the side of the city, and then stands', () => {
    expect(bounceShape(18, 0)).toBeNull();
    expect(bounceShape(18, 2.5)?.blow).toEqual([]);
    expect(bounceShape(18, 4)?.blow).toHaveLength(3);
    expect(bounceShape(18, 6)).toEqual(bounceShape(18));
  });

  it('is laid over the higher side of the road, on an upright one over the right side', () => {
    const top = (home: number): number => {
      const p = bouncePoint({ x: 0, y: 1 }, { x: 0, y: 0 }, home, higherSide(home), 1);
      return Math.abs(Math.cos(home)) < 0.2 ? -p.x : p.y;
    };
    for (const home of [0, 0.7, 2.2, Math.PI, -0.7, -2.2, Math.PI / 2, -Math.PI / 2])
      expect(top(home)).toBeLessThan(0);
  });
});

describe('what the sign keeps clear of', () => {
  const place = (x: number, boxes: PlaceBeside['boxes'] = []): PlaceBeside => ({
    x,
    y: 0,
    edge: 20,
    boxes,
  });
  const way = { start: { x: 0, y: 0 }, home: 0, length: 200 };

  it('counts the air to a box and to the edge, which it may reach 6 px into', () => {
    const box = { x0: 10, y0: -5, x1: 20, y1: 5 };
    expect(bounceAir([{ x: 40, y: 0 }], 3, { edge: 20, boxes: [] })).toBe(40 - 20 + 6 - 3);
    expect(bounceAir([{ x: 40, y: 0 }], 3, { edge: 0, boxes: [box] })).toBe(20 - 3);
    expect(bounceAir([{ x: 15, y: 0 }], 3, { edge: 0, boxes: [box] })).toBeLessThan(0);
  });

  it('lets the blow lie on the edge of the city the group was thrown off', () => {
    const at = [{ x: 15, y: 0 }];
    expect(bounceAir(at, 3, { edge: 20, boxes: [] })).toBeLessThan(0);
    expect(bounceAir(at, 3, { edge: 20, boxes: [], struck: true })).toBe(15 - 20 + 18 - 3);
  });

  it('finds where the helmet has left the one city and where it reaches the other', () => {
    const clear = bounceClear(way, [place(0), place(200)], 30, 1, 1);
    expect(clear?.from).toBeLessThan(200 - 30);
    // The arrow is open towards home, so it may come close: it lies over the edge, never over the middle.
    expect(clear?.to).toBeGreaterThan(0);
    expect(clear?.to).toBeLessThan(45);
  });

  it('shows for less of the way on the side where a sign stands', () => {
    const laurel = { x0: -60, y0: -30, x1: -10, y1: -10 };
    const [high, low] = [-1, 1].map((up) =>
      bounceClear(way, [place(0), place(200, [laurel])], 30, up as 1 | -1, 1),
    );
    expect(low?.share).toBeGreaterThan(high?.share ?? 1);
  });

  it('is nowhere on a road with no room between its cities', () => {
    expect(bounceClear({ ...way, length: 40 }, [place(0), place(40)], 30, 1, 1)).toBeNull();
  });
});
