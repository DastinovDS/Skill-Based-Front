import { describe, expect, it } from 'vitest';
import {
  arrivalAngle,
  ribbonShape,
  barracksAt,
  dashAlong,
  delayLeft,
  delayProgress,
  CP_REJECT,
  ghostLook,
  ghostRejectMs,
  orderBend,
  pathBend,
  polylineLength,
  polylinePrefix,
  ribbonAxis,
  ribbonBody,
  ribbonFilled,
  ribbonOutline,
  axisPoint,
  bonusSpot,
  frontLine,
  ribbonHalfWidth,
  tailStart,
} from './intentLayout.ts';
import { laurelAt } from './placeLayout.ts';
import { GHOST_CP, GHOST_REJECT_MS, GHOST_SHAKE_MS, RIBBON } from './style.ts';

const A = { x: 0, y: 0 };
const B = { x: 200, y: 0 };

describe('ribbonAxis', () => {
  it('starts and ends at the gaps from the cities and bends to the left of the way', () => {
    const axis = ribbonAxis([A, B], 20, 30, 0.15);
    expect(axis[0]).toEqual({ x: 20, y: 0 });
    const last = axis.at(-1);
    expect(last?.x).toBeCloseTo(170);
    expect(last?.y).toBeCloseTo(0);
    // Left of the way east is y > 0 on a y-down screen (n = (-uy, ux)).
    const peak = Math.max(...axis.map((p) => p.y));
    expect(peak).toBeCloseTo((150 * 0.15) / 2, 0);
  });

  it('follows every node of a path and has no repeated joint point', () => {
    const c = { x: 200, y: 200 };
    const axis = ribbonAxis([A, B, c], 10, 10, 0.1);
    expect(axis.length).toBeGreaterThan(16);
    for (let i = 1; i < axis.length; i++) {
      expect(axis[i]).not.toEqual(axis[i - 1]);
    }
    expect(polylineLength(axis)).toBeGreaterThan(380 - 20);
  });

  it('is empty when the gaps swallow the way or there are no legs', () => {
    expect(ribbonAxis([A, { x: 30, y: 0 }], 20, 20, 0.15)).toEqual([]);
    expect(ribbonAxis([A], 10, 10, 0.15)).toEqual([]);
  });
});

describe('ribbonOutline', () => {
  const axis = ribbonAxis([A, B], 16, 20, 0);

  it('has the body, the tail and the head of RIBBON (13.2 wide, an 82% tail, a 31 x 22 head)', () => {
    const ribbon = ribbonOutline(axis, RIBBON.body);
    expect(ribbon).not.toBeNull();
    if (ribbon === null) return;
    const width = (i: number): number => {
      const l = ribbon.outline[i];
      const r = ribbon.outline[ribbon.outline.length - 1 - i];
      return Math.hypot((l?.x ?? 0) - (r?.x ?? 0), (l?.y ?? 0) - (r?.y ?? 0));
    };
    expect(width(0)).toBeCloseTo(RIBBON.body * RIBBON.tailRatio);
    const bodyEnd = ribbon.body.length - 1;
    expect(width(bodyEnd)).toBeCloseTo(RIBBON.body);
    // The head: two corners right after the body, then the tip.
    const head = ribbon.outline[bodyEnd + 1];
    const other = ribbon.outline[bodyEnd + 3];
    expect(
      Math.hypot((head?.x ?? 0) - (other?.x ?? 0), (head?.y ?? 0) - (other?.y ?? 0)),
    ).toBeCloseTo(RIBBON.headWidth);
    const base = ribbon.body.at(-1);
    expect(Math.hypot(ribbon.tip.x - (base?.x ?? 0), ribbon.tip.y - (base?.y ?? 0))).toBeCloseTo(
      RIBBON.headLength,
      0,
    );
  });

  it('shrinks the head of a short ribbon instead of dropping it', () => {
    const short = ribbonAxis([A, { x: 70, y: 0 }], 16, 20, 0);
    const ribbon = ribbonOutline(short, RIBBON.body);
    expect(ribbon).not.toBeNull();
    expect(ribbonOutline([], 16)).toBeNull();
  });
});

describe('ribbonBody', () => {
  it('keeps the narrow tail at least 8 px wide on screen', () => {
    for (const scale of [0.5, 0.8, 1, 2, 4]) {
      expect(ribbonBody(scale) * RIBBON.tailRatio * scale).toBeGreaterThanOrEqual(8 - 1e-9);
    }
    expect(ribbonBody(2)).toBe(RIBBON.body);
  });
});

describe('polylinePrefix and dashAlong', () => {
  const line = [A, B];
  it('cuts a polyline at a fraction of its length', () => {
    expect(polylineLength(polylinePrefix(line, 0.25))).toBeCloseTo(50);
    expect(polylinePrefix(line, 0)).toEqual([]);
    expect(polylineLength(polylinePrefix(line, 2))).toBeCloseTo(200);
  });

  it('cuts dashes 9 long with 5 gaps, and the offset runs the pattern', () => {
    const dashes = dashAlong(line, 9, 5, 0);
    expect(dashes[0]).toEqual([A, { x: 9, y: 0 }]);
    expect(dashes[1]?.[0]).toEqual({ x: 14, y: 0 });
    const run = dashAlong(line, 9, 5, 4);
    expect(run[0]).toEqual([A, { x: 5, y: 0 }]);
    expect(dashAlong(line, 9, 5, 4 + 14)[0]).toEqual(run[0]);
  });

  it('lets a dash bend around a corner', () => {
    const dashes = dashAlong([A, { x: 5, y: 0 }, { x: 5, y: 20 }], 9, 5, 0);
    expect(dashes[0]).toEqual([A, { x: 5, y: 0 }, { x: 5, y: 4 }]);
  });

  it('closes a ring', () => {
    const square = [A, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
    const total = dashAlong(square, 100, 1, 0, true)
      .map(polylineLength)
      .reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(40);
  });
});

describe('a straight ribbon into the centre of the target', () => {
  it('ends exactly at the target when there is no end gap and no bend', () => {
    const axis = ribbonAxis([A, B], 16, 0, 0);
    expect(axis[0]).toEqual({ x: 16, y: 0 });
    expect(axis.at(-1)).toEqual(B);
    expect(new Set(axis.map((p) => p.y))).toEqual(new Set([0]));
    expect(ribbonOutline(axis, RIBBON.body)?.tip).toEqual(B);
  });
});

describe('ribbonFilled', () => {
  const axis = ribbonAxis([A, B], 16, 0, 0);
  const outline = ribbonOutline(axis, RIBBON.body)?.outline ?? [];
  const maxX = (poly: readonly { x: number }[]): number => Math.max(...poly.map((p) => p.x));

  it('is empty at the start, the whole arrow at the end, and grows from the start to the tip between', () => {
    expect(ribbonFilled(outline, axis, 0)).toEqual([]);
    expect(ribbonFilled(outline, axis, 1)).toEqual(outline);
    const half = ribbonFilled(outline, axis, 0.5);
    // Half of the axis from x = 16 to 200.
    expect(maxX(half)).toBeCloseTo(16 + (200 - 16) / 2);
    expect(Math.min(...half.map((p) => p.x))).toBeCloseTo(Math.min(...outline.map((p) => p.x)));
    const most = ribbonFilled(outline, axis, 0.9);
    expect(maxX(most)).toBeGreaterThan(maxX(half));
  });
});

describe('pathBend', () => {
  it('is 0 without waypoints, signed toward the farthest one, and clamped', () => {
    expect(pathBend(A, B, [], 0.3)).toBe(0);
    expect(pathBend(A, B, [{ x: 100, y: 0 }], 0.3)).toBeCloseTo(0);
    // Left of the way A -> B (same side as ribbonAxis bends for a positive share).
    const left = pathBend(A, B, [{ x: 100, y: 20 }], 0.3);
    const right = pathBend(A, B, [{ x: 100, y: -20 }], 0.3);
    expect(left).toBeCloseTo(0.2);
    expect(right).toBeCloseTo(-0.2);
    expect(pathBend(A, B, [{ x: 100, y: 500 }], 0.3)).toBe(0.3);
    expect(
      pathBend(
        A,
        B,
        [
          { x: 50, y: -5 },
          { x: 150, y: -30 },
        ],
        0.3,
      ),
    ).toBeCloseTo(-0.3);
    // The bend matches the axis: the same sign bends ribbonAxis the same way.
    const axis = ribbonAxis([A, B], 0, 0, left);
    expect(Math.max(...axis.map((p) => p.y))).toBeGreaterThan(15);
  });
});

describe('ribbonFilled on a curve', () => {
  it('cuts across the curved axis: more of the outline with more delay, never past the tip', () => {
    const axis = ribbonAxis([A, B], 16, 0, 0.2);
    const outline = ribbonOutline(axis, RIBBON.body)?.outline ?? [];
    const area = (poly: readonly { x: number; y: number }[]): number =>
      Math.abs(
        poly.reduce((sum, p, i) => {
          const q = poly[(i + 1) % poly.length];
          return sum + (q === undefined ? 0 : p.x * q.y - q.x * p.y);
        }, 0) / 2,
      );
    const a3 = area(ribbonFilled(outline, axis, 0.3));
    const a6 = area(ribbonFilled(outline, axis, 0.6));
    expect(a3).toBeGreaterThan(0);
    expect(a6).toBeGreaterThan(a3);
    expect(a6).toBeLessThan(area(outline));
  });
});

describe('orderBend', () => {
  it('keeps a pronounced path bend that already bulges up', () => {
    // Going right the arc bulges up with a negative bend, going left with a positive one.
    expect(orderBend(100, -0.25, 0.12, -0.45)).toBe(-0.25);
    expect(orderBend(-100, 0.2, 0.12, -0.45)).toBe(0.2);
  });

  it('turns a path bend that bulges down into the fixed arc up', () => {
    expect(orderBend(100, 0.25, 0.12, -0.45)).toBe(-0.45);
    expect(orderBend(-100, -0.25, 0.12, -0.45)).toBe(0.45);
  });

  it('gives a straight or nearly straight way the arc up, whichever way it goes', () => {
    expect(orderBend(100, 0, 0.12, -0.45)).toBe(-0.45);
    expect(orderBend(100, -0.05, 0.12, -0.45)).toBe(-0.45);
    expect(orderBend(-100, 0, 0.12, -0.45)).toBe(0.45);
    expect(orderBend(-100, 0.11, 0.12, -0.45)).toBe(0.45);
  });

  it('keeps the sign of the arc for a vertical way', () => {
    expect(orderBend(0, 0, 0.12, -0.45)).toBe(-0.45);
  });

  it('puts the middle of the arc above the chord in both directions, and both arcs on one side', () => {
    const bend = (dx: number) => orderBend(dx, 0, RIBBON.minBend, RIBBON.arcBend);
    const there = ribbonAxis([A, B], 0, 0, bend(B.x - A.x));
    const back = ribbonAxis([B, A], 0, 0, bend(A.x - B.x));
    const mid = (axis: readonly { y: number }[]): number => Math.min(...axis.map((p) => p.y));
    // y down on the screen: above the chord is negative.
    expect(mid(there)).toBeLessThan(-RIBBON.body);
    expect(mid(back)).toBeLessThan(-RIBBON.body);
    expect(mid(there)).toBeCloseTo(mid(back));
  });
});

describe('tailStart', () => {
  it('begins 22 outside the circle when nothing is in the way', () => {
    // Going right, the barracks mark on the left is far from the tail.
    expect(tailStart({ x: 0, y: 0 }, { x: 200, y: 0 }, 17)).toBe(17 + RIBBON.startGap);
  });

  it('is pushed on until the tail is 26 clear of the barracks mark on the left', () => {
    const radius = 17;
    const slot = barracksAt(radius);
    // Going left, along the B1 column: the tail would start on the mark.
    const gap = tailStart({ x: 0, y: 0 }, { x: -200, y: 0 }, radius);
    expect(gap).toBeGreaterThan(radius + RIBBON.startGap);
    expect(Math.hypot(-gap - slot.x, -slot.y)).toBeGreaterThanOrEqual(RIBBON.slotClear);
    // One step less would have been too close, unless it is the first step.
    expect(Math.hypot(-(gap - 3) - slot.x, -slot.y)).toBeLessThan(RIBBON.slotClear);
    // It never runs away.
    expect(gap).toBeLessThanOrEqual(radius + RIBBON.startMax);
  });

  it('is pushed on until the tail is 20 clear of the laurel at the upper right', () => {
    const radius = 17;
    const badge = laurelAt(radius, 1);
    // Along the diagonal of the laurel: the plain start would be on it.
    const dir = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };
    const gap = tailStart({ x: 0, y: 0 }, { x: dir.x * 300, y: dir.y * 300 }, radius);
    expect(gap).toBeGreaterThan(radius + RIBBON.startGap);
    expect(Math.hypot(dir.x * gap - badge.x, dir.y * gap - badge.y)).toBeGreaterThanOrEqual(
      RIBBON.badgeClear,
    );
    expect(gap).toBeLessThanOrEqual(radius + RIBBON.startMax);
  });

  it('survives two cities in one place', () => {
    expect(tailStart(A, A, 14)).toBe(14 + RIBBON.startGap);
  });
});

describe('axisPoint', () => {
  const line = ribbonAxis([A, B], 0, 0, 0);

  it('finds a point at a distance along the axis, with its direction', () => {
    const p = axisPoint(line, 50);
    expect(p?.at.x).toBeCloseTo(50);
    expect(p?.dir).toEqual({ x: 1, y: 0 });
  });

  it('clamps to the ends', () => {
    expect(axisPoint(line, -5)?.at.x).toBeCloseTo(0);
    expect(axisPoint(line, 999)?.at.x).toBeCloseTo(200);
    expect(axisPoint([], 3)).toBeNull();
  });
});

describe('ribbonHalfWidth', () => {
  it('follows ribbonOutline: the tail share, full body at the base of the head, the head down to the tip', () => {
    const total = 200;
    const B = RIBBON.body;
    const head = RIBBON.headLength;
    expect(ribbonHalfWidth(total, 0, B)).toBeCloseTo((B / 2) * RIBBON.tailRatio);
    expect(ribbonHalfWidth(total, total - head - 0.001, B)).toBeCloseTo(B / 2, 1);
    expect(ribbonHalfWidth(total, total - head + 0.001, B)).toBeCloseTo(RIBBON.headWidth / 2, 1);
    expect(ribbonHalfWidth(total, total, B)).toBeCloseTo(0);
    // A short ribbon has a smaller head.
    expect(ribbonHalfWidth(30, 20, B)).toBeLessThan(RIBBON.headWidth / 2);
  });
});

describe('frontLine', () => {
  const axis = ribbonAxis([A, B], 0, 0, 0);

  it('crosses the ribbon at the front of the fill, a little short of both edges', () => {
    const line = frontLine(axis, 0.5, RIBBON.body);
    expect(line).not.toBeNull();
    if (line === null) return;
    const [p, q] = line;
    expect(p.x).toBeCloseTo(100);
    expect(q.x).toBeCloseTo(100);
    // Half the body at the middle of a 200 long ribbon: the tail share widening to the base of the head.
    const run = 200 - RIBBON.headLength;
    const half =
      (RIBBON.body / 2) * (RIBBON.tailRatio + (1 - RIBBON.tailRatio) * (100 / run)) -
      RIBBON.front.inset;
    expect(Math.abs(p.y - q.y)).toBeCloseTo(2 * half);
  });

  it('is none at either end', () => {
    expect(frontLine(axis, 0, RIBBON.body)).toBeNull();
    expect(frontLine(axis, 1, RIBBON.body)).toBeNull();
  });
});

describe('bonusSpot', () => {
  const axis = ribbonAxis([A, B], 16, 25, -0.45);

  it('sits 62 before the end of the arc, on its outer side, clear of the body', () => {
    const spot = bonusSpot(axis, -0.45, RIBBON.body, 10);
    const on = axisPoint(axis, Math.max(20, polylineLength(axis) - 62));
    if (spot === null || on === null) throw new Error('no spot');
    // Going right with a negative bend: the outer side is up (negative y).
    expect(spot.y).toBeLessThan(on.at.y);
    expect(Math.hypot(spot.x - on.at.x, spot.y - on.at.y)).toBeCloseTo(
      RIBBON.body / 2 + RIBBON.bonusMargin + 10,
    );
  });

  it('flips with the bend: an arrow going left bulges up with a positive bend, the pill goes up too', () => {
    const back = ribbonAxis([B, A], 16, 25, 0.45);
    const spot = bonusSpot(back, 0.45, RIBBON.body, 10);
    const on = axisPoint(back, Math.max(20, polylineLength(back) - 62));
    if (spot === null || on === null) throw new Error('no spot');
    expect(spot.y).toBeLessThan(on.at.y);
  });

  it('is none without an axis', () => {
    expect(bonusSpot([], -0.45, RIBBON.body, 10)).toBeNull();
  });
});

describe('delay', () => {
  it('runs from 0 at creation to 1 after planned_delay_ticks (30 in mvp-0)', () => {
    expect(delayProgress(100, 100, 30)).toBe(0);
    expect(delayProgress(100, 115, 30)).toBe(0.5);
    expect(delayProgress(100, 140, 30)).toBe(1);
    expect(delayProgress(100, 90, 30)).toBe(0);
    expect(delayProgress(100, 100, 0)).toBe(1);
  });

  it('counts the ticks left down to zero', () => {
    expect(delayLeft(100, 100, 30)).toBe(30);
    expect(delayLeft(100, 112.6, 30)).toBe(18);
    expect(delayLeft(100, 200, 30)).toBe(0);
  });
});

describe('ghostLook', () => {
  it('is dashed while pending and solid once accepted', () => {
    expect(ghostLook('pending', 0, 0.85, false)).toEqual({ dx: 0, alpha: 0.85, solid: false });
    expect(ghostLook('accepted', 0, 0.85, false).solid).toBe(true);
  });

  it('shakes 200 ms, then fades to nothing', () => {
    const early = ghostLook('rejected', 25, 0.85, false);
    expect(early.dx).not.toBe(0);
    expect(early.alpha).toBe(0.85);
    expect(ghostLook('rejected', GHOST_SHAKE_MS, 0.85, false).dx).toBe(0);
    const mid = ghostLook('rejected', (GHOST_SHAKE_MS + GHOST_REJECT_MS) / 2, 0.85, false);
    expect(mid.alpha).toBeCloseTo(0.425);
    expect(ghostLook('rejected', GHOST_REJECT_MS, 0.85, false).alpha).toBe(0);
  });

  it('does not shake with less motion', () => {
    expect(ghostLook('rejected', 25, 0.85, true).dx).toBe(0);
  });

  it('holds the cut-off arrow of a move refused for its CP, then fades it over its end (#762)', () => {
    expect(ghostRejectMs(CP_REJECT)).toBe(GHOST_CP.rejectMs);
    expect(ghostRejectMs('GROUP_BUSY')).toBe(GHOST_REJECT_MS);
    // Past the end of another refusal it is still whole.
    expect(ghostLook('rejected', GHOST_REJECT_MS, 1, false, CP_REJECT).alpha).toBe(1);
    const fadeFrom = GHOST_CP.rejectMs - GHOST_CP.fadeMs;
    expect(ghostLook('rejected', fadeFrom, 1, false, CP_REJECT).alpha).toBe(1);
    expect(
      ghostLook('rejected', fadeFrom + GHOST_CP.fadeMs / 2, 1, false, CP_REJECT).alpha,
    ).toBeCloseTo(0.5);
    expect(ghostLook('rejected', GHOST_CP.rejectMs, 1, false, CP_REJECT).alpha).toBe(0);
  });
});

describe('arrivalAngle', () => {
  // The threat of V.4 (#1053): Stormcrown's plan on Flatford of the defence chapter's map, an
  // enemy ribbon (no path: the fixed arc that bulges up).
  const stormcrown = { x: 1060, y: 330 };
  const flatford = { x: 600, y: 560 };
  const shape = ribbonShape(stormcrown, flatford, [], 40, 40, 1);
  const axis = shape?.axis ?? [];
  const tip = axis[axis.length - 1] ?? flatford;
  const deg = (r: number): number => (r * 180) / Math.PI;
  const turn = (a: number, b: number): number =>
    Math.abs(deg(Math.atan2(Math.sin(a - b), Math.cos(a - b))));

  it('faces the point where the ribbon touches the target', () => {
    const angle = arrivalAngle(axis, flatford);
    expect(flatford.x + 40 * Math.cos(angle)).toBeCloseTo(tip.x, 6);
    expect(flatford.y + 40 * Math.sin(angle)).toBeCloseTo(tip.y, 6);
  });

  it('points at the side the order comes from, not round the city by the bulge of the arc', () => {
    const angle = arrivalAngle(axis, flatford);
    const fromOrigin = Math.atan2(stormcrown.y - flatford.y, stormcrown.x - flatford.x);
    expect(turn(angle, fromOrigin)).toBeLessThan(2);
    // The tangent at the tip, which the mark faced before, is far round from it.
    const before = axis[axis.length - 2] ?? tip;
    const tangent = Math.atan2(before.y - tip.y, before.x - tip.x);
    expect(turn(tangent, fromOrigin)).toBeGreaterThan(30);
  });

  it('is 0 for a degenerate axis', () => {
    expect(arrivalAngle([], flatford)).toBe(0);
  });
});
