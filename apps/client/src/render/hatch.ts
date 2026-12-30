import { scanLines } from '../units/helmet.ts';
import type { Point } from './camera.ts';

/** Lines at `angle` (radians on screen) `pitch` apart across a closed outline: an owner's hatch. */
export function hatchAcross(
  polygon: readonly Point[],
  angle: number,
  pitch: number,
): [Point, Point][] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Turn the outline so the hatch is horizontal, cut it, and turn the cuts back.
  const turned = polygon.map((p) => ({ x: p.x * c + p.y * s, y: -p.x * s + p.y * c }));
  const back = (p: Point): Point => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c });
  return scanLines(turned, pitch).map(([a, b]) => [back(a), back(b)]);
}
