import { describe, expect, it } from 'vitest';
import {
  dueAlpha,
  finishShow,
  hammerAngle,
  stopShow,
  strikeShow,
  strokesOf,
  wallHeight,
} from './buildWork.ts';

// The expected values are those of ui-style 82 (C "Hammer") and of the accepted mockup
// (build-by-name.html): 10 s once paid (mvp-7), a stroke a second, a tenth of the wall with each.

/** The share of the 10 s at second `s`. */
const at = (s: number): number => s / 10;

describe('the strokes of a build', () => {
  it('strikes once a second: ten strokes in the 100 ticks of mvp-7', () => {
    expect(strokesOf(100, 10)).toBe(10);
    expect(strokesOf(50, 10)).toBe(5);
    expect(strokesOf(0, 10)).toBe(1);
  });

  it('lays a tenth of the wall with each stroke, and holds it until the next one', () => {
    expect(strikeShow(at(0.9), 10, false).laid).toBe(0);
    for (const n of [1, 3, 9]) {
      expect(strikeShow(at(n + 0.5), 10, false).laid).toBeCloseTo(n / 10, 9);
      expect(strikeShow(at(n + 0.99), 10, false).laid).toBeCloseTo(n / 10, 9);
    }
  });

  it('never shows the wall whole before the last stroke lands', () => {
    for (let s = 0; s <= 10; s += 0.05)
      expect(strikeShow(at(s), 10, false).laid).toBeLessThan(0.91);
  });

  it('lands on the beat, lifts slowly and falls fast', () => {
    expect(strikeShow(at(3), 10, false).lift).toBe(0);
    const [slow, high, falling] = [3.4, 3.8, 3.95].map((s) => strikeShow(at(s), 10, false).lift);
    expect(slow).toBeGreaterThan(0.3);
    expect(slow).toBeLessThan(0.7);
    expect(high).toBe(1);
    expect(falling).toBeLessThan(1);
    expect(strikeShow(at(3.9999), 10, false).lift).toBeLessThan(0.01);
    // Raised, the head is half a radian higher than at rest.
    expect(hammerAngle(1) - hammerAngle(0)).toBeCloseTo(0.5, 9);
  });

  it('throws sparks for 0.22 s after a stroke, and none at the start of the build', () => {
    expect(strikeShow(0, 10, false).sparks).toBeNull();
    expect(strikeShow(at(4.11), 10, false).sparks).toBeCloseTo(0.5, 3);
    expect(strikeShow(at(4.3), 10, false).sparks).toBeNull();
  });

  it('is the same at a tick however it was reached: a replay or a late page sees the same stroke', () => {
    expect(strikeShow(at(6.2), 10, false)).toEqual(strikeShow((62 / 100) * 1, 10, false));
  });

  it('stands still under less motion: the hammer raised, the courses at once, no sparks', () => {
    const early = strikeShow(at(4.01), 10, true);
    expect(early).toEqual({ laid: 0.4, lift: 0.85, sparks: null });
    expect(strikeShow(at(4.9), 10, true)).toEqual(early);
  });
});

describe('dueAlpha: the next charge due', () => {
  it('breathes once in 1.8 s of match time, and is steady under less motion', () => {
    expect(dueAlpha(0, 10, false)).toBeCloseTo(0.25, 9);
    expect(dueAlpha(9, 10, false)).toBeCloseTo(0.85, 9);
    expect(dueAlpha(18, 10, false)).toBeCloseTo(0.25, 9);
    expect(dueAlpha(9, 10, true)).toBe(dueAlpha(0, 10, true));
  });
});

describe('finishShow: the last stroke', () => {
  it('goes from 25 px back to 20 in 0.3 s under a flash and a burst that are gone after 0.5 s', () => {
    expect(finishShow(0, false)).toEqual({ size: 25, flash: 0.85, burst: 0 });
    expect(finishShow(150, false)?.size).toBeCloseTo(22.5, 9);
    expect(finishShow(300, false)?.size).toBe(20);
    expect(finishShow(460, false)?.flash).toBe(0);
    expect(finishShow(500, false)).toBeNull();
  });

  it('is the standing building at once under less motion', () => {
    expect(finishShow(0, true)).toBeNull();
  });
});

describe('stopShow: a build a capture stops', () => {
  it('sinks and fades in 0.6 s', () => {
    expect(stopShow(0, false)).toEqual({ alpha: 1, sink: 0 });
    expect(stopShow(300, false)?.alpha).toBeCloseTo(0.5, 9);
    expect(stopShow(599, false)?.sink).toBeCloseTo(5, 1);
    expect(stopShow(600, false)).toBeNull();
  });

  it('stands faint and still for the same time under less motion', () => {
    expect(stopShow(10, true)).toEqual(stopShow(500, true));
    expect(stopShow(600, true)).toBeNull();
  });
});

describe('wallHeight: the wall fills by area', () => {
  it('is nothing at 0 and the whole solid at 1', () => {
    expect(wallHeight('barracks', 0)).toBe(0);
    expect(wallHeight('barracks', 1)).toBeCloseTo(17.5, 6);
    expect(wallHeight('factory', 1)).toBeCloseTo(19, 6);
  });

  it('puts half of the barracks under the line at one half', () => {
    // The walls, 18 by 10, and the gable, 18 by 7.5 over 2: 247.5; half of it is 6.875 of the walls.
    expect(wallHeight('barracks', 0.5)).toBeCloseTo(6.875, 1);
  });

  it('does not give the thin chimney of the factory a quarter of the time', () => {
    // The body 18.5 by 10.5, three teeth of 5 by 3.5 over 2, the chimney 3.5 by 8.5: 250.25. The
    // chimney above the teeth, 3.5 by 5, is 7 % of it and 26 % of the height of 19.
    expect(wallHeight('factory', 1 - 17.5 / 250.25)).toBeCloseTo(14, 1);
  });
});
