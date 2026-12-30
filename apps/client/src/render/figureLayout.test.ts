import { describe, expect, it } from 'vitest';
import type { EnemyGroup } from '../protocol.gen.ts';
import {
  brim,
  cameOutOfFog,
  dissolveAlpha,
  entryMarks,
  FIGURE,
  headCorners,
  heading,
  headLength,
  plateScale,
  plateText,
} from './figureLayout.ts';

const figure = (fields: Partial<EnemyGroup>): EnemyGroup => ({
  id: 'f',
  pos: 300,
  toward_b: true,
  detail: 'exact',
  mode: 'attack',
  units: 4,
  charged: 3,
  units_range: null,
  ...fields,
});

// ui-style 99, A: the plate has the charges alone, and only where the helmet cannot say them.
describe('plateText: the charges of a group charged in part', () => {
  it('writes the charges, never the units: those stand in the helmet', () => {
    expect(plateText(figure({}))).toBe('3');
    expect(plateText(figure({ units: 12, charged: 11 }))).toBe('11');
  });

  it('has no plate where the fill says it: all charged, none charged', () => {
    expect(plateText(figure({ charged: 4 }))).toBeNull();
    expect(plateText(figure({ charged: 0 }))).toBeNull();
  });

  it('has no plate for a range, at presence and for numbers the level does not carry', () => {
    const units_range = { low: 3, high: 5 };
    expect(plateText(figure({ detail: 'range', units: null, units_range }))).toBeNull();
    expect(plateText(figure({ detail: 'range', units_range }))).toBeNull();
    expect(plateText(figure({ detail: 'presence', units: null, charged: null }))).toBeNull();
    expect(plateText(figure({ units: null, charged: null }))).toBeNull();
  });
});

describe('dissolveAlpha: in over 24 units from the border point', () => {
  it('is 0 on the border point and 1 from 24 units on', () => {
    expect(dissolveAlpha(0)).toBe(0);
    expect(dissolveAlpha(FIGURE.dissolve)).toBe(1);
    expect(dissolveAlpha(500)).toBe(1);
  });

  it('grows evenly between them', () => {
    expect(dissolveAlpha(FIGURE.dissolve / 2)).toBeCloseTo(0.5);
    expect(dissolveAlpha(6)).toBeLessThan(dissolveAlpha(12));
  });

  it('never goes below 0', () => {
    expect(dissolveAlpha(-3)).toBe(0);
  });
});

describe('heading and the pointer head', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: 0 };

  it('points along the road to the end the figure goes to', () => {
    expect(heading(a, b, true)).toEqual({ x: 1, y: 0 });
    expect(heading(a, b, false)).toEqual({ x: -1, y: 0 });
  });

  it('survives a road of no length', () => {
    expect(heading(a, a, true)).toEqual({ x: 1, y: 0 });
  });

  it('is barbed: the tip ahead, the notch between the barbs', () => {
    const [tipX, tipY, , barb, notch, middle, , other] = headCorners(12);
    expect([tipX, tipY, middle]).toEqual([12, 0, 0]);
    expect(notch).toBeGreaterThan(0);
    expect(barb).toBe(-(other ?? 0));
    // As the head of the orders: about as wide as long.
    expect(2 * (barb ?? 0)).toBeCloseTo(13, 0);
  });

  it('keeps a least and a most size on the screen', () => {
    expect(headLength(1)).toBe(12);
    expect(headLength(0.4)).toBe(9.5);
    expect(headLength(4)).toBe(22);
  });

  it('stands off the brim of the helmet, whichever way it looks', () => {
    expect(brim(18, 14, 10, { x: 1, y: 0 })).toBeCloseTo(18);
    expect(brim(18, 14, 10, { x: 0, y: -1 })).toBeCloseTo(14);
    expect(brim(18, 14, 10, { x: 0, y: 1 })).toBeCloseTo(10);
    // Round a corner of the box it is farther out than either side, never as far as the corner.
    const corner = brim(18, 18, 18, { x: Math.SQRT1_2, y: Math.SQRT1_2 });
    expect(corner).toBeGreaterThan(18);
    expect(corner).toBeLessThan(18 * Math.SQRT2);
  });
});

describe('entryMarks: a figure that came out of the fog', () => {
  it('spreads one ring and fades it within 0.7 s', () => {
    const start = entryMarks(0, false).ring;
    const mid = entryMarks(0.4, false).ring;
    expect(start?.radius).toBeCloseTo(FIGURE.entry.from);
    expect(mid?.radius).toBeGreaterThan(start?.radius ?? Infinity);
    expect(mid?.alpha).toBeLessThan(start?.alpha ?? 0);
    expect(entryMarks(0.7, false).ring).toBeNull();
  });

  it('keeps the tick for 2 s, fading over the last second', () => {
    expect(entryMarks(0, false).tick?.alpha).toBe(1);
    expect(entryMarks(1, false).tick?.alpha).toBe(1);
    expect(entryMarks(1.5, false).tick?.alpha).toBeCloseTo(0.5);
    expect(entryMarks(2, false).tick).toBeNull();
  });

  it('has no ring with "less motion", but keeps the tick', () => {
    const marks = entryMarks(0.2, true);
    expect(marks.ring).toBeNull();
    expect(marks.tick).not.toBeNull();
  });

  it('has nothing before the figure was seen', () => {
    expect(entryMarks(-0.1, false)).toEqual({ ring: null, tick: null });
  });
});

describe('cameOutOfFog', () => {
  it('is a figure first seen close to the border point, not one already deep in its half', () => {
    expect(cameOutOfFog(5)).toBe(true);
    expect(cameOutOfFog(FIGURE.entryNear)).toBe(true);
    expect(cameOutOfFog(FIGURE.entryNear + 1)).toBe(false);
  });
});

describe('the size of the plate (ui-style 97)', () => {
  it('keeps the number of the plate at 15 px or more and its own size close up', () => {
    for (const s of [0.4, 0.8, 1, 1.2, 2, 3]) {
      expect(plateScale(s) * s * FIGURE.plate.fontSize).toBeGreaterThanOrEqual(15);
    }
    expect(plateScale(3)).toBeCloseTo(1, 1);
  });
});
