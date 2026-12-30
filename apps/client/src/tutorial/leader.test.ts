import { describe, expect, it } from 'vitest';
import { crossings, leaderLine, type Rect } from './leader.ts';

// The line from a card to what it points at (docs/design/tutorial.md, section 8).
describe('the Leader card', () => {
  const size = { w: 330, h: 120 };

  it('ties the plate to the edge of a circle and to the side of a box', () => {
    const line = leaderLine({ kind: 'circle', x: 100, y: 300, r: 20 }, { x: 300, y: 250 }, size);
    expect(line.from).toEqual({ x: 300, y: 300 });
    expect(line.to.x).toBeCloseTo(136);
    expect(line.to.y).toBeCloseTo(300);
    const box = leaderLine({ kind: 'box', x: 10, y: 8, w: 200, h: 36 }, { x: 100, y: 200 }, size);
    expect(box.to.y).toBe(51);
  });
});

// The leader keeps off the signs and names of the places (#1133).
describe('the leader and the signs', () => {
  const size = { w: 340, h: 200 };
  const target = { kind: 'circle' as const, x: 300, y: 400, r: 40 };

  it('counts the signs the leader runs through', () => {
    const at = { x: 900, y: 600 };
    const { from, to } = leaderLine(target, at, size);
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const on: Rect = [mid.x - 5, mid.y - 5, mid.x + 5, mid.y + 5];
    expect(crossings(target, at, size, [on, [0, 0, 10, 10]])).toBe(1);
  });
});
