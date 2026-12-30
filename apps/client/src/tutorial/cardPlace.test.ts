import { describe, expect, it } from 'vitest';
import { findSpot, type CardScene, type Size, type Spot } from './cardPlace.ts';
import { covers, crossings, leaderLine, type Rect } from './leader.ts';

// What a card may cover and what it never does, in the order of docs/design/tutorial.md, section 8.
describe('the place of a card', () => {
  const area: Rect = [10, 60, 1270, 710];
  const usual: Size = { w: 340, h: 200 };
  const narrow: Size = { w: 268, h: 250 };
  const target = { kind: 'circle' as const, x: 640, y: 400, r: 30 };
  const place: Rect = [584, 344, 696, 456];

  const scene = (over: Partial<CardScene>): CardScene => ({
    area,
    keep: [place],
    ahead: [],
    soft: [],
    signs: [],
    target,
    ...over,
  });
  const found = (spot: Spot | null): Spot => {
    if (spot === null) throw new Error('no spot');
    return spot;
  };

  it('stands near its target, whole on the page, off the target itself', () => {
    const spot = found(findSpot(scene({}), [usual]));
    expect(covers(spot, usual, [place])).toBe(false);
    expect(spot.x).toBeGreaterThanOrEqual(area[0]);
    expect(spot.y).toBeGreaterThanOrEqual(area[1]);
    expect(spot.x + usual.w).toBeLessThanOrEqual(area[2]);
    expect(spot.y + usual.h).toBeLessThanOrEqual(area[3]);
    const { from } = leaderLine(target, spot, usual);
    expect(Math.hypot(from.x - target.x, from.y - target.y)).toBeLessThan(120);
  });

  it('gives up the closeness before it covers a place it does not name', () => {
    // Places all round the target; the only free ground is far off at the left.
    const ring = { box: [300, 60, 1270, 710] as const, weight: 8 };
    const spot = found(findSpot(scene({ target: { ...target, x: 500 }, soft: [ring] }), [narrow]));
    expect(covers(spot, narrow, [ring.box])).toBe(false);
  });

  it('covers a place it does not name before it changes its shape', () => {
    const everywhere = { box: area, weight: 8 };
    expect(found(findSpot(scene({ soft: [everywhere] }), [usual, narrow])).shape).toBe(0);
  });

  it('takes another shape before it covers what it must not', () => {
    // A column 300 px wide is free at the right: only the narrow card goes in.
    const spot = found(findSpot(scene({ keep: [[10, 60, 970, 710]] }), [usual, narrow]));
    expect(spot.shape).toBe(1);
    expect(spot.x).toBeGreaterThanOrEqual(970);
  });

  it('keeps the room of the next menu, and gives it up when there is no other spot', () => {
    const menu: Rect = [10, 60, 970, 710];
    const beside = found(findSpot(scene({ ahead: [menu] }), [usual, narrow]));
    expect([beside.shape, covers(beside, narrow, [menu])]).toEqual([1, false]);
    const over = found(findSpot(scene({ ahead: [area] }), [usual, narrow]));
    expect([over.shape, covers(over, usual, [place])]).toEqual([0, false]);
  });

  it('says so when every spot covers something it must not', () => {
    expect(findSpot(scene({ keep: [[200, 60, 1080, 710]] }), [usual, narrow])).toBeNull();
    expect(findSpot(scene({ area: [0, 0, 200, 100] }), [usual])).toBeNull();
  });

  it('keeps the leader off the names', () => {
    const keep: Rect[] = [[380, 280, 900, 520]];
    const plain = found(findSpot(scene({ keep }), [usual]));
    const { from, to } = leaderLine(target, plain, usual);
    const [x, y] = [(from.x + to.x) / 2, (from.y + to.y) / 2];
    const name: Rect = [x - 20, y - 8, x + 20, y + 8];
    const spot = found(findSpot(scene({ keep, signs: [name] }), [usual]));
    expect(crossings(target, spot, usual, [name])).toBe(0);
  });
});
