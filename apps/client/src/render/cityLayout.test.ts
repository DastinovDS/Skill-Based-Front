import { describe, expect, it } from 'vitest';
import { cityRadius, ringRadius, showsBarracks } from './cityLayout.ts';

describe('cityRadius', () => {
  it.each([
    [0, 11],
    [2, 11],
    [3, 14],
    [4, 14],
    [5, 17],
    [6, 17],
    [7, 20],
    [12, 20],
  ])('capacity %i gives radius %i (round 3: smaller than ui-style.md 9.4)', (capacity, radius) => {
    expect(cityRadius(capacity)).toBe(radius);
  });

  it('puts the ring 7 outside the body', () => {
    expect(ringRadius(17)).toBe(24);
  });
});

describe('showsBarracks: the barracks of a city (DEC-26)', () => {
  it('is drawn only for a city that is known to have one, and only with the city development on', () => {
    expect(showsBarracks(true, true)).toBe(true);
    expect(showsBarracks(false, true)).toBe(false);
    // A foreign city not next to an own node (DEC-31): the snapshot says `null`.
    expect(showsBarracks(null, true)).toBe(false);
    // Without the city development every city may recruit: no icon.
    expect(showsBarracks(true, false)).toBe(false);
  });
});
