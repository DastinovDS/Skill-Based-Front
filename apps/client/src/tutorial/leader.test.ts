import { describe, expect, it } from 'vitest';
import { covers, crossings, leaderLine, placeCard, type Rect } from './leader.ts';

// The hint card stands near its target and off every place, mark and HUD piece (the walkthrough's
// placement, docs/design/tutorial.md section 8).
describe('the Leader card', () => {
  const area: Rect = [0, 60, 1280, 800];
  const size = { w: 330, h: 120 };

  it('stands close to its target without covering it or an obstacle', () => {
    const target = { kind: 'circle' as const, x: 640, y: 400, r: 30 };
    const blocked: Rect = [700, 300, 1000, 500];
    const at = placeCard(target, size, area, [[584, 344, 696, 456], blocked]);
    const box: Rect = [at.x, at.y, at.x + size.w, at.y + size.h];
    const hits = (r: Rect): boolean =>
      !(box[2] <= r[0] || box[0] >= r[2] || box[3] <= r[1] || box[1] >= r[3]);
    expect(hits([584, 344, 696, 456])).toBe(false);
    expect(hits(blocked)).toBe(false);
    expect(at.y).toBeGreaterThanOrEqual(60);
    const near = Math.hypot(
      Math.max(box[0] - 640, 0, 640 - box[2]),
      Math.max(box[1] - 400, 0, 400 - box[3]),
    );
    expect(near).toBeLessThan(160);
  });

  it('ties the plate to the edge of a circle and to the side of a box', () => {
    const line = leaderLine({ kind: 'circle', x: 100, y: 300, r: 20 }, { x: 300, y: 250 }, size);
    expect(line.from).toEqual({ x: 300, y: 300 });
    expect(line.to.x).toBeCloseTo(136);
    expect(line.to.y).toBeCloseTo(300);
    const box = leaderLine({ kind: 'box', x: 10, y: 8, w: 200, h: 36 }, { x: 100, y: 200 }, size);
    expect(box.to.y).toBe(51);
  });

  it('keeps off the line-up of a fight even where that costs room near the target (P7)', () => {
    const target = { kind: 'circle' as const, x: 640, y: 400, r: 30 };
    // It stands over the place and fills the band above it.
    const fight: Rect = [300, 200, 980, 360];
    const at = placeCard(target, size, area, [[584, 344, 696, 456]], [fight]);
    expect(covers(at, size, [fight])).toBe(false);
    expect(covers({ x: 320, y: 250 }, size, [fight])).toBe(true);
  });
});

// The leader keeps off the signs and names of the places (#1133).
describe('the leader and the signs', () => {
  const area: Rect = [0, 60, 1280, 800];
  const size = { w: 340, h: 200 };
  const target = { kind: 'circle' as const, x: 300, y: 400, r: 40 };

  it('counts the signs the leader runs through', () => {
    const at = { x: 900, y: 600 };
    const { from, to } = leaderLine(target, at, size);
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const on: Rect = [mid.x - 5, mid.y - 5, mid.x + 5, mid.y + 5];
    expect(crossings(target, at, size, [on, [0, 0, 10, 10]])).toBe(1);
  });

  it('places the card so that the leader crosses no sign', () => {
    // The target's surroundings are taken: the card stands further off, and its leader is long.
    const blocked: Rect[] = [[180, 280, 520, 520]];
    const plain = placeCard(target, size, area, blocked);
    // A name in the middle of the way to that spot.
    const { from, to } = leaderLine(target, plain, size);
    const [x, y] = [(from.x + to.x) / 2, (from.y + to.y) / 2];
    const name: Rect = [x - 20, y - 8, x + 20, y + 8];
    expect(crossings(target, plain, size, [name])).toBe(1);
    const at = placeCard(target, size, area, [...blocked, name], [], [name]);
    expect(crossings(target, at, size, [name])).toBe(0);
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.y + size.h).toBeLessThanOrEqual(800);
  });
});
