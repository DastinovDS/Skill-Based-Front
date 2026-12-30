/**
 * Where a card of the tutorial or a hint stands (`docs/design/tutorial.md`, section 8; #1092): it
 * never covers the interface, an open menu, a thing to click or what its text is about (`keep`).
 * Everything else gives way in this order: the closeness to the target (the leader still points at
 * it), the places and roads the text does not name (`soft`), the shape of the card. When no spot is
 * left, `findSpot` says so and the caller makes room (`cardPlacer.ts`). Pure, client px.
 */
import { centreOf, crossings, type Placement, type Rect, type Target } from './leader.ts';

export interface Size {
  readonly w: number;
  readonly h: number;
}

/** What may be covered when it must: `weight` is what 64 px of it cost, in px of distance. */
export interface Soft {
  readonly box: Rect;
  readonly weight: number;
}

export interface CardScene {
  /** The part of the page the card may stand in. */
  readonly area: Rect;
  /** Never covered. */
  readonly keep: readonly Rect[];
  /** Kept free for what the next clicks will open (a menu); given up before the card asks for room. */
  readonly ahead: readonly Rect[];
  readonly soft: readonly Soft[];
  /** The signs and names the leader keeps off. */
  readonly signs: readonly Rect[];
  readonly target: Target | null;
}

export interface Spot extends Placement {
  /** The index of the shape it is found for. */
  readonly shape: number;
}

/** The raster the page is searched on, px: a box takes every cell it touches. */
const CELL = 8;
/** The card stands at least so far from its target, and up to `free` px away costs nothing. */
const NEAR = { least: 40, free: 90, tight: 30, far: 1 } as const;
/** What a leader over a sign or a name costs, px of distance. */
const CROSSED = 400;

/** Sums over the cells of a page: what lies under any box of cells in four look-ups. */
class Raster {
  readonly cols: number;
  readonly rows: number;
  private readonly area: Rect;
  private readonly cells: Float64Array;
  private sums: Float64Array | null = null;

  constructor(area: Rect) {
    this.area = area;
    this.cols = Math.max(0, Math.floor((area[2] - area[0]) / CELL));
    this.rows = Math.max(0, Math.floor((area[3] - area[1]) / CELL));
    this.cells = new Float64Array(this.cols * this.rows);
  }

  /** Marks the cells `box` touches; the dearest mark of a cell counts. */
  add(box: Rect, weight: number): void {
    const x0 = Math.max(0, Math.floor((box[0] - this.area[0]) / CELL));
    const y0 = Math.max(0, Math.floor((box[1] - this.area[1]) / CELL));
    const x1 = Math.min(this.cols, Math.ceil((box[2] - this.area[0]) / CELL));
    const y1 = Math.min(this.rows, Math.ceil((box[3] - this.area[1]) / CELL));
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const i = y * this.cols + x;
        this.cells[i] = Math.max(this.cells[i] ?? 0, weight);
      }
    this.sums = null;
  }

  /** The sum of the marks under `w` x `h` cells from (x, y). */
  under(x: number, y: number, w: number, h: number): number {
    const s = (this.sums ??= this.summed());
    const line = this.cols + 1;
    const at = (cx: number, cy: number): number => s[cy * line + cx] ?? 0;
    return at(x + w, y + h) - at(x, y + h) - at(x + w, y) + at(x, y);
  }

  private summed(): Float64Array {
    const line = this.cols + 1;
    const s = new Float64Array(line * (this.rows + 1));
    for (let y = 0; y < this.rows; y++) {
      let row = 0;
      for (let x = 0; x < this.cols; x++) {
        row += this.cells[y * this.cols + x] ?? 0;
        s[(y + 1) * line + x + 1] = (s[y * line + x + 1] ?? 0) + row;
      }
    }
    return s;
  }
}

/** The spot of the smallest cost for one shape; `null`: every one covers something of `taken`. */
function bestFor(scene: CardScene, size: Size, taken: Raster, cost: Raster): Placement | null {
  const w = Math.ceil(size.w / CELL);
  const h = Math.ceil(size.h / CELL);
  const { target } = scene;
  // Without a target the card stands at the upper right.
  const c = target === null ? { x: scene.area[2], y: scene.area[1] } : centreOf(target);
  let best: Placement | null = null;
  let least = Number.POSITIVE_INFINITY;
  for (let row = 0; row + h <= taken.rows; row++) {
    for (let col = 0; col + w <= taken.cols; col++) {
      if (taken.under(col, row, w, h) > 0) continue;
      const at = { x: scene.area[0] + col * CELL, y: scene.area[1] + row * CELL };
      const nx = Math.min(at.x + size.w, Math.max(at.x, c.x));
      const ny = Math.min(at.y + size.h, Math.max(at.y, c.y));
      const d = Math.hypot(nx - c.x, ny - c.y);
      let sum = cost.under(col, row, w, h) + Math.max(0, d - NEAR.free) * NEAR.far;
      if (target !== null) sum += Math.max(0, NEAR.least - d) * NEAR.tight;
      // The leader is looked at only for a spot that could still win.
      if (sum < least && target !== null) sum += CROSSED * crossings(target, at, size, scene.signs);
      if (sum < least) {
        least = sum;
        best = at;
      }
    }
  }
  return best;
}

/**
 * The best spot for the card in the first of its `shapes` that has one, the room for the next menu
 * kept as long as some shape has a spot beside it; `null`: every spot covers something of `keep`.
 */
export function findSpot(scene: CardScene, shapes: readonly Size[]): Spot | null {
  const cost = new Raster(scene.area);
  for (const { box, weight } of scene.soft) cost.add(box, weight);
  const taken = new Raster(scene.area);
  for (const box of scene.keep) taken.add(box, 1);
  const wide = new Raster(scene.area);
  for (const box of [...scene.keep, ...scene.ahead]) wide.add(box, 1);
  for (const raster of scene.ahead.length > 0 ? [wide, taken] : [taken]) {
    for (const [shape, size] of shapes.entries()) {
      const at = bestFor(scene, size, raster, cost);
      if (at !== null) return { ...at, shape };
    }
  }
  return null;
}
