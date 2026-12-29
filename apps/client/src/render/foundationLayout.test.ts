import { describe, expect, it } from 'vitest';
import {
  activeShare,
  alertAlpha,
  foundationAlert,
  foundationBox,
  foundationOn,
  foundationSize,
  iconBox,
  markSeats,
  pieceBoxes,
  socketAt,
  socketCount,
  socketKinds,
} from './foundationLayout.ts';
import { BUILDING, FOUNDATION } from './style.ts';

describe('socketKinds: what each socket shows (from the snapshot)', () => {
  const queue = { progress: 10, unitTicks: 30, waiting: false, sockets: 3, selected: false };

  it('is the unit under way, then the units ordered, then dark recesses', () => {
    expect(socketKinds({ ...queue, count: 2 })).toEqual(['active', 'queued', 'empty']);
    expect(socketKinds({ ...queue, count: 3 })).toEqual(['active', 'queued', 'queued']);
    expect(socketKinds({ ...queue, count: 1 })).toEqual(['active', 'empty', 'empty']);
  });

  it('dashes the free sockets of the selected city, all of them with no queue', () => {
    expect(socketKinds({ ...queue, count: 1, selected: true })).toEqual(['active', 'free', 'free']);
    expect(socketKinds({ ...queue, count: 0, selected: true })).toEqual(['free', 'free', 'free']);
  });

  it('shows the unit made that waits for room full', () => {
    expect(socketKinds({ ...queue, count: 2, waiting: true })).toEqual(['full', 'queued', 'empty']);
    expect(activeShare({ progress: 30, unitTicks: 30, waiting: true })).toBe(1);
  });

  it('keeps queue_max sockets, more only when the queue is longer', () => {
    expect(socketCount({ count: 0, sockets: 3 })).toBe(3);
    expect(socketCount({ count: 5, sockets: 3 })).toBe(5);
    expect(socketKinds({ ...queue, count: 4 })).toHaveLength(4);
  });

  it('makes the share of the unit under way from its ticks, clamped', () => {
    expect(activeShare({ progress: 15, unitTicks: 30, waiting: false })).toBeCloseTo(0.5, 9);
    expect(activeShare({ progress: 45, unitTicks: 30, waiting: false })).toBe(1);
    expect(activeShare({ progress: 5, unitTicks: 0, waiting: false })).toBe(0);
  });
});

describe('foundationOn, foundationAlert, alertAlpha', () => {
  it('stands the barracks on its foundation while it recruits, or selected where it may', () => {
    expect(foundationOn(1, false, 3)).toBe(true);
    expect(foundationOn(0, false, 3)).toBe(false);
    expect(foundationOn(0, true, 3)).toBe(true);
    expect(foundationOn(0, true, 0)).toBe(false);
  });

  it('rims it in amber with no room or a fight in the city, never with no queue', () => {
    expect(foundationAlert(1, true, false)).toBe(true);
    expect(foundationAlert(1, false, true)).toBe(true);
    expect(foundationAlert(1, false, false)).toBe(false);
    expect(foundationAlert(0, true, true)).toBe(false);
  });

  it('pulses between the low and full, still with "less motion"', () => {
    expect(alertAlpha(0, false)).toBe(FOUNDATION.alert.low);
    expect(alertAlpha(1, false)).toBe(1);
    expect(alertAlpha(0, true)).toBe(1);
  });
});

describe('the foundation under the barracks', () => {
  const size = BUILDING.ref;

  it('stands the barracks on it: its top rule is the ground line, it is centred under the icon', () => {
    const seat = { x: 30, y: -12 };
    const f = foundationBox(seat, size, 3);
    const icon = iconBox('barracks', seat, size);
    // The ground line (9 in the 26-unit box) is the foundation's top; the icon's casing reaches past it.
    expect(f.y0).toBeCloseTo(seat.y + (9 * size) / BUILDING.box, 9);
    expect(icon.y1).toBeGreaterThan(f.y0);
    expect((f.x0 + f.x1) / 2).toBeCloseTo(seat.x, 9);
    // Wider than the barracks, as the mockup: a building on its base.
    expect(f.x1 - f.x0).toBeGreaterThan(icon.x1 - icon.x0 - 2 * FOUNDATION.casing);
  });

  it('scales with the icon and grows a socket at a time', () => {
    const a = foundationBox({ x: 0, y: 0 }, size, 3);
    const b = foundationBox({ x: 0, y: 0 }, size * 2, 3);
    expect(b.x1 - b.x0).toBeCloseTo(2 * (a.x1 - a.x0), 9);
    expect(foundationSize(4).width - foundationSize(3).width).toBeCloseTo(
      FOUNDATION.cell + FOUNDATION.gap,
      9,
    );
  });

  it('lays the sockets left to right inside its padding', () => {
    const { width } = foundationSize(3);
    expect(socketAt(0).x).toBe(FOUNDATION.padX);
    expect(socketAt(2).x + FOUNDATION.cell + FOUNDATION.padX).toBeCloseTo(width, 9);
    // A slide is a fraction of a socket's pitch.
    expect(socketAt(0.5).x - socketAt(0).x).toBeCloseTo((FOUNDATION.cell + FOUNDATION.gap) / 2, 9);
  });

  it('puts the CP marks of the walks in a row under it, centred', () => {
    const marks = markSeats(3, 2);
    expect(marks).toHaveLength(2);
    expect((marks[0]?.x ?? 0) + (marks[1]?.x ?? 0)).toBeCloseTo(0, 9);
    expect(marks[0]?.y).toBeGreaterThan(foundationBox({ x: 0, y: 0 }, size, 3).y1);
    expect(pieceBoxes({ x: 0, y: 0 }, size, 3, 2)).toHaveLength(3);
    expect(pieceBoxes({ x: 0, y: 0 }, size, 3, 0)).toHaveLength(2);
  });
});
