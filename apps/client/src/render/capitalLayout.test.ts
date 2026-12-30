import { describe, expect, it } from 'vitest';
import type { CapitalDanger } from '../match/capitalDanger.ts';
import {
  clearOf,
  DangerClock,
  edgePlace,
  RAYS,
  SealSeat,
  stripsBox,
  type Moment,
  type Pose,
} from './capitalLayout.ts';

/** Runs a clock over dangers of so many ms each, a frame every 20 ms; the pose at the end of each. */
function run(
  steps: readonly (readonly [CapitalDanger, number])[],
  over: Partial<Moment> = {},
): { poses: (Pose | null)[]; beats: number[] } {
  const clock = new DangerClock();
  const poses: (Pose | null)[] = [];
  const beats: number[] = [];
  let now = 1000;
  clock.step({ danger: 'none', now, frameMs: 20, jump: true, reduced: false });
  for (const [danger, ms] of steps) {
    // The first frame of a danger has its time.
    let pose = clock.step({ danger, now, frameMs: 20, jump: false, reduced: false, ...over });
    for (let t = 20; t <= ms; t += 20) {
      now += 20;
      pose = clock.step({ danger, now, frameMs: 20, jump: false, reduced: false, ...over });
      beats.push(pose?.beat ?? -1);
    }
    poses.push(pose);
  }
  return { poses, beats };
}

// ui-style 92: 1.5 px coming, 1.8 fighting, 2.0 at the edge of the screen.
it('keeps the lines as thin as the owner chose them', () => {
  expect(RAYS.map.line).toEqual({ coming: 1.5, fighting: 1.8 });
  expect(RAYS.edge.line).toEqual({ coming: 2, fighting: 2 });
});

// ui-style 89 and 92, "Movements".
describe('DangerClock', () => {
  it('fades in within 320 ms, broken when they come and whole when they fight at once', () => {
    const { poses } = run([
      ['coming', 160],
      ['coming', 160],
    ]);
    expect(poses[0]?.there).toBeGreaterThan(0.5);
    expect(poses[0]?.there).toBeLessThan(1);
    expect(poses[1]).toMatchObject({ there: 1, solid: 0 });
    expect(run([['fighting', 20]]).poses[0]?.solid).toBe(1);
  });

  it('closes its gaps within 320 ms when the fight begins, and opens them again', () => {
    const { poses } = run([
      ['coming', 400],
      ['fighting', 100],
      ['fighting', 220],
      ['coming', 320],
    ]);
    expect(poses[1]?.solid).toBeGreaterThan(0);
    expect(poses[1]?.solid).toBeLessThan(1);
    expect(poses[2]).toMatchObject({ there: 1, solid: 1 });
    expect(poses[3]?.solid).toBe(0);
  });

  it('goes within 160 ms, without a look of its own', () => {
    const { poses } = run([
      ['fighting', 400],
      ['none', 80],
      ['none', 80],
    ]);
    expect(poses[1]?.there).toBeCloseTo(0.5);
    expect(poses[1]?.solid).toBe(1);
    expect(poses[2]).toBeNull();
  });

  it('beats as long as the danger lasts: every 1.8 s coming, every 1.1 s fighting', () => {
    const tops = (beats: number[]): number =>
      beats.filter((b, i) => b > (beats[i - 1] ?? 2) && b >= (beats[i + 1] ?? 2)).length;
    expect(tops(run([['coming', 18_000]]).beats)).toBe(10);
    expect(tops(run([['fighting', 11_000]]).beats)).toBe(10);
  });

  it('does not beat faster in a fast replay: never more than the real time', () => {
    // The picture runs 16 times as fast as the clock on the wall.
    const { beats } = run([['coming', 18_000]], { frameMs: 20 / 16 });
    const top = beats.findIndex((b) => b > 0.999);
    expect((top + 1) * (20 / 16)).toBeCloseTo(900, -2);
  });

  it('stands with a picture that stands', () => {
    const clock = new DangerClock();
    const at = { danger: 'coming' as const, now: 500, frameMs: 20, reduced: false };
    clock.step({ ...at, jump: true });
    const moved = clock.step({ ...at, now: 800, frameMs: 300, jump: false });
    expect(clock.step({ ...at, now: 800, jump: false })).toEqual(moved);
  });

  it('is there at once after a jump, and with less motion, which does not beat', () => {
    const clock = new DangerClock();
    const at = { danger: 'fighting' as const, now: 5000, frameMs: 20 };
    expect(clock.step({ ...at, jump: true, reduced: false })).toMatchObject({ there: 1, solid: 1 });
    const still = new DangerClock();
    still.step({ ...at, danger: 'none', jump: true, reduced: true });
    expect(still.step({ ...at, jump: false, reduced: true })).toEqual({
      there: 1,
      solid: 1,
      beat: 0,
    });
    expect(still.step({ ...at, now: 6000, danger: 'none', jump: false, reduced: true })).toBeNull();
  });
});

describe('SealSeat', () => {
  const [a, b, c] = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 200, y: 0 },
  ];
  const spots = [a, b, c];
  const yes = (): boolean => true;

  it('takes the first free place in view and keeps it', () => {
    const seat = new SealSeat();
    expect(seat.step(spots, (p) => p !== a, yes, 0, false)).toEqual({ at: b, there: 1 });
    expect(seat.step(spots, yes, yes, 100, false)?.at).toBe(b);
  });

  // Section 92: it shrinks away at the old place in 160 ms, then grows at the new one in 320.
  it('moves when its place is taken: gone here, then there', () => {
    const seat = new SealSeat();
    seat.step(spots, yes, yes, 0, false);
    const free = (p: { x: number }): boolean => p.x > 0;
    seat.step(spots, free, yes, 1000, false);
    expect(seat.step(spots, free, yes, 1080, false)).toEqual({ at: a, there: 0.5 });
    const grown = seat.step(spots, free, yes, 1320, false);
    expect(grown?.at).toBe(b);
    expect(grown?.there).toBeLessThan(1);
    expect(seat.step(spots, free, yes, 1480, false)).toEqual({ at: b, there: 1 });
  });

  it('moves at once with less motion', () => {
    const seat = new SealSeat();
    seat.step(spots, yes, yes, 0, true);
    expect(seat.step(spots, (p) => p.x > 0, yes, 10, true)).toEqual({ at: b, there: 1 });
  });

  it('is nowhere when none of its places is in view', () => {
    expect(new SealSeat().step(spots, yes, () => false, 0, false)).toBeNull();
  });
});

describe('edgePlace', () => {
  const view = { x0: 0, y0: 48, x1: 1280, y1: 800 };

  it('stands where the way to the capital leaves the screen, the seal inside it', () => {
    const { at } = edgePlace(view, { x: -700, y: 424 }, 22, []);
    expect(at.y).toBeCloseTo(424, 0);
    expect(at.x).toBe(28);
  });

  it('steps aside up to 80 px for a city and its name', () => {
    const city = { x0: 0, y0: 400, x1: 60, y1: 450 };
    const { at } = edgePlace(view, { x: -700, y: 424 }, 22, [city]);
    expect(clearOf([city], at, 26)).toBe(true);
    expect(Math.abs(at.y - 424)).toBeLessThanOrEqual(80);
  });

  it('stays beside the alert strips, on a phone too', () => {
    for (const screen of [view, { x0: 0, y0: 48, x1: 375, y1: 812 }]) {
      const { at } = edgePlace(screen, { x: (screen.x0 + screen.x1) / 2, y: -900 }, 22, []);
      expect(clearOf([stripsBox(screen)], at, 26)).toBe(true);
    }
  });

  it('stays beside the strips drawn at the interface scale 150 % (ui-style 67)', () => {
    const large = stripsBox(view, 1.5);
    const usual = stripsBox(view);
    expect(large.x1 - large.x0).toBe(1.5 * (usual.x1 - usual.x0));
    expect(large.y1 - large.y0).toBe(1.5 * (usual.y1 - usual.y0));
    const { at } = edgePlace(view, { x: (view.x0 + view.x1) / 2, y: -900 }, 22, [], 1.5);
    expect(clearOf([large], at, 26)).toBe(true);
  });

  it('stands in a corner when the capital is behind it', () => {
    const { at } = edgePlace(view, { x: -1280, y: 1552 }, 22, []);
    expect(at).toEqual({ x: 28, y: 772 });
  });
});
