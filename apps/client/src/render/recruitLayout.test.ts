import { describe, expect, it } from 'vitest';
import {
  HALF,
  asideAt,
  enterAt,
  fightSizeAt,
  footprint,
  frontAt,
  gapAt,
  lightAt,
  nudgeAt,
  partsAt,
  rowAt,
  sizeAt,
  stepAt,
  walkAt,
} from './recruitLayout.ts';
import { RECRUIT } from './style.ts';

// The numbers are those of ui-style.md, section 87.
const ABOVE = -Math.PI / 2;
const seat = { angle: ABOVE, lean: 0 };

describe('the recruit stack: sizes and places (#1084, ui-style 87)', () => {
  it('has helmets of 27 px, 22 px in a fight, never under 20 px at the zooms of a match', () => {
    expect(sizeAt(1)).toBe(27);
    expect(fightSizeAt(1)).toBe(22);
    for (const zoom of [0.4, 0.6, 1, 1.7, 3]) {
      expect(sizeAt(zoom)).toBeGreaterThanOrEqual(20);
      expect(fightSizeAt(zoom)).toBeLessThan(sizeAt(zoom));
    }
  });

  it('stands 8.5 px off the edge, each queued one 0.44 of a helmet aside and 0.28 up', () => {
    expect(gapAt(1)).toBe(8.5);
    const front = frontAt(ABOVE, 30, 27, 8.5);
    expect(front.x).toBeCloseTo(0, 9);
    // The gap is to the casing of the helmet.
    expect(front.y).toBeCloseTo(-(30 + 8.5 + HALF.y * 27 + RECRUIT.pad), 9);
    expect(stepAt(1, ABOVE)).toEqual({ x: 0.44, y: -0.28 });
    expect(stepAt(2, ABOVE)).toEqual({ x: 0.88, y: -0.56 });
    // At the left of a city the steps lead away from it.
    expect(stepAt(1, Math.PI).x).toBe(-0.44);
    expect(RECRUIT.lining).toBe(0.72);
  });

  it('makes a row at the edge in a fight, the front one first, leading outward beside a city', () => {
    const over = [0, 1, 2].map((j) => rowAt(j, 3, seat));
    expect(over.every((p) => p.y === 0)).toBe(true);
    expect((over[0]?.x ?? 0) + (over[2]?.x ?? 0)).toBeCloseTo(0, 9);
    const beside = [0, 1, 2].map((j) => rowAt(j, 3, { angle: Math.PI, lean: 0 }).x);
    expect(beside[0]).toBeCloseTo(0, 9);
    expect(beside[1]).toBeLessThan(0);
    expect(beside[2]).toBeLessThan(beside[1] ?? 0);
  });

  it('makes 16 px of room for an attack over its side, 5 px beside a city, none for one from afar', () => {
    expect(Math.abs(asideAt(ABOVE, ABOVE + 0.2))).toBe(16);
    expect(Math.abs(asideAt(0, 0.2))).toBe(5);
    // Away from the attack, whichever side it comes from.
    expect(Math.sign(asideAt(ABOVE, ABOVE + 0.2))).toBe(-Math.sign(asideAt(ABOVE, ABOVE - 0.2)));
    expect(Math.abs(asideAt(ABOVE, Math.PI / 2))).toBe(0);
    expect(asideAt(ABOVE, null)).toBe(0);
  });

  it('keeps clear of the city, in full and as the row', () => {
    for (const zoom of [0.6, 1, 1.7]) {
      const { full, small } = footprint(seat, 30, zoom);
      expect(full).toHaveLength(3);
      for (const b of [...full, ...small]) expect(b.y1).toBeLessThan(-30);
    }
  });
});

describe('the unit under way: three real parts, one a second', () => {
  const at = (seconds: number, halt = 0, still = false) => partsAt(seconds / 3, halt, still);

  it('starts from the helmet that is not begun', () => {
    const { brim, strap, lining, shell, inside } = at(0);
    for (const alpha of [brim.alpha, strap.alpha, lining.alpha, shell.alpha, inside])
      expect(alpha).toBe(0);
  });

  it('brings the brim with its strap from 12 px beside, then the lining and the shell from 8 to 10 px above', () => {
    expect(at(0.1).brim.x).toBe(12);
    expect(at(0.1).lining.alpha).toBe(0);
    expect(at(1.1).lining.y).toBeCloseTo(-7.8, 9);
    expect(at(1.1).shell.alpha).toBe(0);
    expect(at(2.1).shell.y).toBeCloseTo(-10.2, 9);
  });

  it('has a part in its place when its second is over', () => {
    for (const [seconds, parts] of [
      [1, ['brim']],
      [2, ['brim', 'lining']],
      [3, ['brim', 'lining', 'shell']],
    ] as const) {
      const now = at(seconds);
      for (const name of ['brim', 'lining', 'shell'] as const)
        expect(now[name].alpha > 0, `${name} at ${String(seconds)} s`).toBe(
          (parts as readonly string[]).includes(name),
        );
      expect([now.brim.x, now.brim.y, now.strap.turn].every((v) => Math.abs(v) < 1e-9)).toBe(true);
      if (seconds > 1) expect(Math.abs(now.lining.y)).toBeLessThan(1e-9);
    }
    expect(at(3).inside).toBe(1);
  });

  it('is white on its way and takes the colour over the next 0.4 s', () => {
    expect(at(0.5).brim.light).toBe(1);
    expect(at(1.1).brim.light).toBeGreaterThan(0);
    expect(at(1.1).brim.light).toBeLessThan(1);
    expect(at(1.3).brim.light).toBe(0);
    expect(at(1.5).lining.light).toBe(1);
    expect(lightAt(1.3)).toBe(0);
  });

  it('shows in a fight only the parts in their place, none of them white', () => {
    const now = at(1.5, 1);
    expect(now.brim).toMatchObject({ alpha: 1, light: 0, x: 0 });
    expect(now.lining.alpha).toBe(0);
  });

  it('with less motion a part is there when its second is over, without a light', () => {
    expect(at(0.9, 0, true).brim.alpha).toBe(0);
    expect(at(1, 0, true).brim).toMatchObject({ alpha: 1, light: 0, x: 0 });
    expect(at(1.9, 0, true).lining.alpha).toBe(0);
  });
});

describe('the ways of a made unit', () => {
  it('moves from its seat into the middle of the city', () => {
    const from = enterAt(0, seat, 30, 1);
    expect(from.w).toBe(27);
    expect(Math.hypot(from.x, from.y)).toBeCloseTo(Math.abs(frontAt(ABOVE, 30, 27, gapAt(1)).y), 9);
    expect(from.alpha).toBe(1);
    const to = enterAt(1, seat, 30, 1);
    expect(Math.hypot(to.x, to.y)).toBeCloseTo(0, 9);
    expect(to.alpha).toBe(0);
    // 600 ms at 10 ticks a second.
    expect(RECRUIT.enter.ticks).toBe(6);
  });

  it('goes round the city to the road of its rally point, never over the city', () => {
    const to = { x: 45, y: 10 };
    for (let q = 0; q <= 0.85; q += 0.05) {
      const p = walkAt(q, seat, 30, 1, to, 30);
      expect(Math.hypot(p.x, p.y)).toBeGreaterThan(30);
    }
    const end = walkAt(1, seat, 30, 1, to, 30);
    expect(end.x).toBeCloseTo(45, 6);
    expect(end.y).toBeCloseTo(10, 6);
  });

  it('nudges three times 1 s by 2.5 px without room, then rests', () => {
    expect(nudgeAt(5)).toBe(2.5);
    expect(nudgeAt(15)).toBe(2.5);
    expect(nudgeAt(25)).toBe(2.5);
    expect(nudgeAt(10)).toBe(0);
    for (const age of [30, 35, 1000, Infinity]) expect(nudgeAt(age)).toBe(0);
  });
});
