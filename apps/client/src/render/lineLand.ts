/**
 * Whose land a point of the map is (#1077): a small picture of the areas, since the search for the place
 * of a line-up asks thousands of times. Pure, no canvas.
 */
import type { Point } from './camera.ts';

/** Ground that belongs to no city: a lake or a river. */
export const WATER = -1;
/** Off the map. */
export const OUTSIDE = -2;

/** The city whose area holds the point (world units), `WATER` or `OUTSIDE`. */
export type LandAt = (x: number, y: number) => number;

/** World units to a cell of the picture: finer than a helmet's foot, coarse enough to be cheap. */
const CELL = 3;

/** Paints `polygon` (cells of the picture) with `id`, row by row, even-odd. */
function paint(ids: Int16Array, w: number, h: number, polygon: readonly Point[], id: number): void {
  let top = Infinity;
  let bottom = -Infinity;
  for (const p of polygon) {
    top = Math.min(top, p.y);
    bottom = Math.max(bottom, p.y);
  }
  for (let j = Math.max(0, Math.ceil(top - 0.5)); j < h && j + 0.5 <= bottom; j++) {
    const y = j + 0.5;
    const cuts: number[] = [];
    polygon.forEach((a, i) => {
      const b = polygon[(i + 1) % polygon.length];
      if (b === undefined || a.y <= y === b.y <= y) return;
      cuts.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
    });
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      const from = Math.max(0, Math.ceil((cuts[i] ?? 0) - 0.5));
      const to = Math.min(w, Math.ceil((cuts[i + 1] ?? 0) - 0.5));
      if (to > from) ids.fill(id, j * w + from, j * w + to);
    }
  }
}

/** The picture of the areas `cells` (by city id) of a map of `width` by `height` world units. */
export function landOf(
  cells: readonly (readonly Point[])[],
  width: number,
  height: number,
): LandAt {
  const w = Math.max(1, Math.ceil(width / CELL));
  const h = Math.max(1, Math.ceil(height / CELL));
  const ids = new Int16Array(w * h).fill(WATER);
  cells.forEach((cell, id) => {
    paint(
      ids,
      w,
      h,
      cell.map((p) => ({ x: p.x / CELL, y: p.y / CELL })),
      id,
    );
  });
  return (x, y) => {
    const i = Math.floor(x / CELL);
    const j = Math.floor(y / CELL);
    return i < 0 || j < 0 || i >= w || j >= h ? OUTSIDE : (ids[j * w + i] ?? OUTSIDE);
  };
}
