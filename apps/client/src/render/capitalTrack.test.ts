import { describe, expect, it } from 'vitest';
import { ringOf } from './capitalLand.ts';
import {
  clipRing,
  exitOf,
  onRect,
  pieces,
  rectPath,
  rectTrack,
  within,
  type Span,
} from './capitalTrack.ts';

const SCREEN = { x0: 0, y0: 0, x1: 100, y1: 50 };
const EYE = { x: 0, y: 0, zoom: 1 };
const square = (x: number, y: number, size: number) =>
  ringOf([
    { x, y },
    { x: x + size, y },
    { x: x + size, y: y + size },
    { x, y: y + size },
  ]);
const length = (spans: readonly Span[]): number => spans.reduce((sum, [a, b]) => sum + b - a, 0);

describe('clipRing', () => {
  it('leaves a ring that is all in view whole', () => {
    expect(clipRing(square(10, 10, 20), EYE, SCREEN)).toEqual({
      whole: true,
      ring: [[0, 80]],
      frame: [],
    });
  });

  it('closes a ring that is partly in view along the edge of the screen', () => {
    // Its right half is past the right edge: 10 of the upper and of the lower side and the left side stay.
    const clip = clipRing(square(90, 10, 20), EYE, SCREEN);
    expect(clip.whole).toBe(false);
    expect(length(clip.ring)).toBeCloseTo(40);
    // The right edge begins 100 along the frame; the land lies on it from y 10 to 30.
    expect(clip.frame).toEqual([[110, 130]]);
  });

  it('follows the camera', () => {
    const clip = clipRing(square(90, 10, 20), { x: -50, y: 0, zoom: 1 }, SCREEN);
    expect(clip.whole).toBe(true);
  });

  it('has nothing out of view, and the whole frame inside a land larger than the screen', () => {
    expect(clipRing(square(200, 0, 20), EYE, SCREEN)).toMatchObject({ ring: [], frame: [] });
    expect(clipRing(square(-50, -50, 300), EYE, SCREEN)).toMatchObject({
      ring: [],
      frame: [[0, 300]],
    });
  });
});

describe('the frame of the screen', () => {
  it('is left where the way to a place out of view crosses it', () => {
    expect(exitOf(SCREEN, { x: 550, y: 25 })).toEqual({ x: 100, y: 25 });
    expect(exitOf(SCREEN, { x: 50, y: -500 })).toEqual({ x: 50, y: 0 });
    expect(exitOf(SCREEN, { x: 100, y: 50 })).toEqual({ x: 100, y: 50 });
  });

  it('knows where along it a point lies, and goes round its corners', () => {
    const track = rectTrack(SCREEN);
    for (const s of [0, 40, 120, 180, 260])
      expect(onRect(SCREEN, track.point(s).at)).toBeCloseTo(s);
    expect(track.part(90, 110)).toEqual([
      { x: 90, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 10 },
    ]);
  });

  it('has a line beside it that turns the same corners', () => {
    const path = rectPath(SCREEN);
    expect(path.place(10, 50)).toEqual({ x: 50, y: 10 });
    expect(path.place(10, 100)).toEqual({ x: 90, y: 10 });
    expect(path.place(-5, 100)).toEqual({ x: 105, y: -5 });
  });
});

describe('dashes', () => {
  const PIECE = { on: 5, off: 3 };

  it('begin and end a stretch with a whole piece', () => {
    // 24 spaces: three pieces of 5 and two gaps of 3 are 21 of them, so a space grows a little.
    const { starts, unit } = pieces([10, 130], 5, PIECE, false);
    expect(starts).toHaveLength(3);
    expect(starts[0]).toBe(10);
    expect((starts[2] as number) + 5 * unit).toBeCloseTo(130);
    expect(unit).toBeCloseTo(120 / 21);
  });

  it('go round a whole ring without a seam', () => {
    const { starts, unit } = pieces([0, 160], 5, PIECE, true);
    expect(starts).toEqual([0, 40, 80, 120]);
    expect(unit).toBe(5);
  });

  it('are cut to what is in view, across the start of the line too', () => {
    expect(within([[90, 110]], [[0, 20]], 100)).toEqual([[100, 110]]);
  });
});
