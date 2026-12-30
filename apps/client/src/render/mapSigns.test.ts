import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIGNS,
  SignFade,
  figureDue,
  isFull,
  nameDue,
  roomDue,
  type MapSigns,
  type SignReasons,
} from './mapSigns.ts';

// ui-style 93 and the issue #1107: which places show their name and the figure of their room.
const NOTHING: SignReasons = {
  hover: null,
  selected: null,
  targets: new Set(),
  full: new Set(),
  ranges: new Set(),
  spoken: [],
};
const PLACE = 4;
const off: MapSigns = { names: false, capacity: false };

describe('the four settings', () => {
  it('names on and capacity off are the defaults', () => {
    expect(DEFAULT_SIGNS).toEqual({ names: true, capacity: false });
  });

  it.each([
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ])('names %s, capacity %s: a place with no reason of its own follows them', (names, capacity) => {
    expect(nameDue(PLACE, { names, capacity }, NOTHING)).toBe(names);
    expect(figureDue(PLACE, { names, capacity }, NOTHING)).toBe(capacity);
  });
});

describe('the figure with `City capacity` off', () => {
  const due = (why: Partial<SignReasons>): boolean =>
    figureDue(PLACE, DEFAULT_SIGNS, { ...NOTHING, ...why });

  it('shows where a selected own group can go, and nowhere else', () => {
    expect(due({ targets: new Set([2, PLACE]) })).toBe(true);
    expect(due({ targets: new Set([2, 3]) })).toBe(false);
  });

  it('shows at a full place, under the pointer and at the selected place', () => {
    expect(due({ full: new Set([PLACE]) })).toBe(true);
    expect(due({ hover: PLACE })).toBe(true);
    expect(due({ selected: PLACE })).toBe(true);
    expect(due({ hover: 1, selected: 2, full: new Set([3]) })).toBe(false);
  });

  it('always shows a range of units, without the room until there is a reason for it (#1156)', () => {
    const ranges = new Set([PLACE]);
    expect(due({ ranges })).toBe(true);
    expect(roomDue(PLACE, DEFAULT_SIGNS, { ...NOTHING, ranges })).toBe(false);
    expect(roomDue(PLACE, DEFAULT_SIGNS, { ...NOTHING, ranges, hover: PLACE })).toBe(true);
    expect(roomDue(PLACE, { names: true, capacity: true }, { ...NOTHING, ranges })).toBe(true);
  });

  it('does not show because an alert speaks of the place: that is a reason for the name', () => {
    expect(due({ spoken: [PLACE] })).toBe(false);
  });
});

describe('the name with `City names` off', () => {
  const due = (why: Partial<SignReasons>): boolean => nameDue(PLACE, off, { ...NOTHING, ...why });

  it('shows under the pointer, on the selection and while an alert or a toast speaks of the place', () => {
    expect(due({ hover: PLACE })).toBe(true);
    expect(due({ selected: PLACE })).toBe(true);
    expect(due({ spoken: [1, PLACE] })).toBe(true);
  });

  it('does not show for a target of a group or a full place', () => {
    expect(due({ targets: new Set([PLACE]), full: new Set([PLACE]) })).toBe(false);
  });
});

describe('isFull: the two numbers of the figure, of units that are known', () => {
  it('is units at or above the capacity', () => {
    expect(isFull(5, 6)).toBe(false);
    expect(isFull(6, 6)).toBe(true);
    expect(isFull(12, 10)).toBe(true);
  });

  it('is never said of a range or a mere presence', () => {
    expect(isFull(null, 3)).toBe(false);
    expect(isFull(3, null)).toBe(false);
  });
});

describe('SignFade: a sign comes and goes in 160 ms', () => {
  const on = (): boolean => true;
  const none = (): boolean => false;

  it('is there after 160 ms, and tells which places moved', () => {
    const fade = new SignFade(2);
    const first = (id: number): boolean => id === 0;
    expect(fade.step(first, 80)).toEqual([0]);
    expect(fade.of(0)).toBeGreaterThan(0);
    expect(fade.of(0)).toBeLessThan(1);
    expect(fade.step(first, 80)).toEqual([0]);
    expect(fade.of(0)).toBe(1);
    expect(fade.of(1)).toBe(0);
    // At rest nothing is told: no redraw.
    expect(fade.step(first, 16)).toEqual([]);
  });

  it('turns back from where it is', () => {
    const fade = new SignFade(1);
    fade.step(on, 40);
    const there = fade.of(0);
    fade.step(none, 20);
    expect(fade.of(0)).toBeGreaterThan(0);
    expect(fade.of(0)).toBeLessThan(there);
    fade.step(none, 20);
    expect(fade.of(0)).toBe(0);
  });

  it('is there at once with less motion', () => {
    const fade = new SignFade(1);
    fade.step(on, Infinity);
    expect(fade.of(0)).toBe(1);
    fade.step(none, Infinity);
    expect(fade.of(0)).toBe(0);
  });
});
