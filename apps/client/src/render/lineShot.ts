/**
 * The way of a shot between two units, the etched arch of "Parry" (#856; ui-style 54): a shallow arch
 * bowed up the screen, cut out of the map behind a small head. Two shots that cancel meet at its top;
 * one that hits flies all of it. Pure functions.
 */
import type { Point } from './camera.ts';

const ETCH = {
  /** The cut kept behind the head, a share of the arch, and the points along it. */
  tail: 0.42,
  steps: 18,
  /** The bow of the arch: this share of its chord, never less nor more than these. */
  lift: { share: 0.62, min: 14, max: 26 },
} as const;

/** The pace of the octagram of a bonus shot (#812): its two squares turn against each other, radians a second. */
const OCTA_PACE = { outer: 4.2, inner: -3.3, ease: 0.25 } as const;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const easeOutQuad = (p: number): number => 1 - (1 - clamp01(p)) ** 2;
export const easeOut = (p: number): number => 1 - (1 - clamp01(p)) ** 3;
export const easeInOut = (p: number): number => {
  const t = clamp01(p);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};

/** The angles of the two squares of an octagram `seconds` after it left. */
export function octaAngles(seconds: number): { outer: number; inner: number } {
  const t = Math.max(0, seconds);
  const ease = Math.min(1, t / OCTA_PACE.ease);
  return { outer: OCTA_PACE.outer * t * ease + Math.PI / 4, inner: OCTA_PACE.inner * t * ease };
}

/**
 * The point at `s` (0..1) of the arch from `a` to `b`: a parabola bowed up the screen by
 * `ETCH.lift` of its chord (kept between its least and most, times `scale`). The arch from `b` to `a`
 * is the same curve run backwards, so two shots of a pair meet at its top (s = 0.5).
 */
export function archPoint(a: Point, b: Point, s: number, scale: number): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy) || 1;
  let nx = -dy / length;
  let ny = dx / length;
  // Up the screen; on a vertical chord, to the left.
  if (ny > 0 || (ny === 0 && nx > 0)) {
    nx = -nx;
    ny = -ny;
  }
  const lift = Math.min(
    ETCH.lift.max * scale,
    Math.max(ETCH.lift.min * scale, length * ETCH.lift.share),
  );
  const bow = lift * 4 * s * (1 - s);
  return { x: a.x + dx * s + nx * bow, y: a.y + dy * s + ny * bow };
}

/** The cut of a shot whose head is at `s`: points from its tail (not before 0) to the head. */
export function etchPoints(from: Point, to: Point, s: number, scale: number): Point[] {
  const s0 = Math.max(0, s - ETCH.tail);
  const points: Point[] = [];
  for (let i = 0; i <= ETCH.steps; i++) {
    points.push(archPoint(from, to, s0 + ((s - s0) * i) / ETCH.steps, scale));
  }
  return points;
}

/** The unit tangent at the end of a run of points (the direction of a head). */
export function headDirection(points: readonly Point[]): Point {
  const head = points[points.length - 1];
  const before = points[points.length - 2];
  if (head === undefined || before === undefined) return { x: 1, y: 0 };
  const dx = head.x - before.x;
  const dy = head.y - before.y;
  const length = Math.hypot(dx, dy);
  return length === 0 ? { x: 1, y: 0 } : { x: dx / length, y: dy / length };
}
