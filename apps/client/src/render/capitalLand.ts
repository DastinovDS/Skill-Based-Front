/**
 * The land of the own capital and the lines the sign of its danger runs along (#1089, ui-style 92):
 * everywhere the same way inside its border, clear of the owner's band, of both players' border lines and
 * of the road forts, which all lie on it.
 *
 * A line is a contour of the distance to the border, so it has no spikes and no crossings however the
 * coast runs. The distances are found once for a match (the land never changes). Pure, no PixiJS.
 */
import type { MapFile } from '../protocol.gen.ts';
import type { Point } from './camera.ts';
import type { CellEdge } from './regionLayout.ts';

/** The grid of the distances and how far from the border they are kept, world units. */
const STEP = 2;
const REACH = 44;
/** A pond or a spur of the land smaller than this gets no line, square world units. */
const LEAST_AREA = 1500;
/** The places a seal may take on a line. */
const SPOTS = 160;

/** A closed line with the way along it. */
export interface Ring {
  readonly pts: readonly Point[];
  /** The way from the first point to each point, and all of it (the last entry closes the ring). */
  readonly along: readonly number[];
  readonly length: number;
}

export function ringOf(pts: readonly Point[]): Ring {
  const along = [0];
  let sum = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length] as Point;
    sum += Math.hypot(q.x - p.x, q.y - p.y);
    along.push(sum);
  });
  return { pts, along, length: sum };
}

function areaOf(pts: readonly Point[]): number {
  let sum = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length] as Point;
    sum += p.x * q.y - q.x * p.y;
  });
  return sum / 2;
}

/** The angle between two ways, radians. */
const turnOf = (a: number, b: number): number =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export class CapitalLand {
  private readonly x0: number;
  private readonly y0: number;
  private readonly w: number;
  private readonly h: number;
  /** The distance to the border, below 0 outside; at most `REACH`. */
  private readonly field: Float32Array;
  private readonly lines = new Map<number, readonly Ring[]>();
  private ranked: { readonly key: string; readonly spots: readonly Point[] } | null = null;

  constructor(
    cell: readonly Point[],
    edges: readonly CellEdge[],
    /** The city in it, and the ways its roads leave it (radians). */
    readonly city: Point,
    readonly roads: readonly number[],
  ) {
    const xs = cell.map((p) => p.x);
    const ys = cell.map((p) => p.y);
    this.x0 = Math.min(...xs) - STEP;
    this.y0 = Math.min(...ys) - STEP;
    this.w = Math.ceil((Math.max(...xs) - this.x0) / STEP) + 2;
    this.h = Math.ceil((Math.max(...ys) - this.y0) / STEP) + 2;
    this.field = new Float32Array(this.w * this.h).fill(REACH);
    for (const { a, b } of edges) this.near(a, b);
    this.outside(cell);
  }

  /** The distances to one piece of the border, for the points of the grid it may be the nearest to. */
  private near(a: Point, b: Point): void {
    const { field, w, h } = this;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const length2 = dx * dx + dy * dy || 1;
    const col = (x: number): number => (x - this.x0) / STEP;
    const row = (y: number): number => (y - this.y0) / STEP;
    const i1 = Math.min(w - 1, Math.floor(col(Math.max(a.x, b.x) + REACH)));
    const j1 = Math.min(h - 1, Math.floor(row(Math.max(a.y, b.y) + REACH)));
    const i0 = Math.max(0, Math.ceil(col(Math.min(a.x, b.x) - REACH)));
    for (let j = Math.max(0, Math.ceil(row(Math.min(a.y, b.y) - REACH))); j <= j1; j++) {
      const py = this.y0 + j * STEP - a.y;
      for (let i = i0; i <= i1; i++) {
        const px = this.x0 + i * STEP - a.x;
        const k = Math.min(1, Math.max(0, (px * dx + py * dy) / length2));
        const [ox, oy] = [px - k * dx, py - k * dy];
        const d = Math.sqrt(ox * ox + oy * oy);
        const at = j * w + i;
        if (d < (field[at] as number)) field[at] = d;
      }
    }
  }

  /** The points outside the land get their distance below 0, a row of the grid at a time. */
  private outside(cell: readonly Point[]): void {
    const { field, w, h } = this;
    for (let j = 0; j < h; j++) {
      const y = this.y0 + j * STEP;
      const cuts: number[] = [];
      cell.forEach((a, k) => {
        const b = cell[(k + 1) % cell.length] as Point;
        if (a.y > y !== b.y > y) cuts.push(a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y));
      });
      cuts.sort((p, q) => p - q);
      let passed = 0;
      for (let i = 0; i < w; i++) {
        while (passed < cuts.length && (cuts[passed] as number) <= this.x0 + i * STEP) passed++;
        const at = j * w + i;
        if (passed % 2 === 0) field[at] = -(field[at] as number);
      }
    }
  }

  /**
   * The lines `inset` units inside the border, the longest first, clockwise on the screen. The land may
   * fall into parts; the smallest get none.
   */
  line(inset: number): readonly Ring[] {
    const key = Math.min(REACH - 2 * STEP, Math.round(inset * 4) / 4);
    let rings = this.lines.get(key);
    if (rings === undefined) {
      rings = this.contour(key);
      this.lines.set(key, rings);
    }
    return rings;
  }

  private contour(inset: number): Ring[] {
    const loops = this.march(inset);
    const longest = loops.reduce<readonly Point[]>(
      (x, y) => (Math.abs(areaOf(y)) > Math.abs(areaOf(x)) ? y : x),
      [],
    );
    // A hole (a lake in the land) turns the other way.
    const turn = Math.sign(areaOf(longest));
    return loops
      .filter((loop) => areaOf(loop) * turn > LEAST_AREA)
      .map((loop) => ringOf(this.smooth(turn < 0 ? loop.reverse() : loop)))
      .sort((a, b) => b.length - a.length);
  }

  /** Marching squares: a piece of the line for every square of the grid, then joined by their ends. */
  private march(inset: number): Point[][] {
    const { w, h, field } = this;
    const at = (i: number, j: number): number => (field[j * w + i] as number) - inset;
    const next = new Map<number, number>();
    const where = new Map<number, Point>();
    /** The point where the line cuts a side of the grid: right of (i, j), or down from it. */
    const cut = (i: number, j: number, down: boolean): number => {
      const id = (j * w + i) * 2 + (down ? 1 : 0);
      if (!where.has(id)) {
        const far = down ? at(i, j + 1) : at(i + 1, j);
        const k = (STEP * at(i, j)) / (at(i, j) - far);
        const x = this.x0 + i * STEP;
        const y = this.y0 + j * STEP;
        where.set(id, down ? { x, y: y + k } : { x: x + k, y });
      }
      return id;
    };
    for (let j = 0; j + 1 < h; j++) {
      for (let i = 0; i + 1 < w; i++) {
        const [a, b, c, d] = [
          at(i, j) > 0,
          at(i + 1, j) > 0,
          at(i + 1, j + 1) > 0,
          at(i, j + 1) > 0,
        ];
        if (a === b && b === c && c === d) continue;
        // Round the square: where it comes into the land, and the next side, where it goes out again.
        const sides: { readonly into: boolean; readonly id: number }[] = [];
        if (a !== b) sides.push({ into: b, id: cut(i, j, false) });
        if (b !== c) sides.push({ into: c, id: cut(i + 1, j, true) });
        if (c !== d) sides.push({ into: d, id: cut(i, j + 1, false) });
        if (d !== a) sides.push({ into: a, id: cut(i, j, true) });
        sides.forEach((s, k) => {
          const out = sides[(k + 1) % sides.length];
          if (s.into && out !== undefined) next.set(out.id, s.id);
        });
      }
    }
    const loops: Point[][] = [];
    for (const start of [...next.keys()]) {
      const loop: Point[] = [];
      let id = start;
      for (let to = next.get(id); to !== undefined; to = next.get(id)) {
        next.delete(id);
        loop.push(where.get(id) as Point);
        id = to;
      }
      if (loop.length > 2) loops.push(loop);
    }
    return loops;
  }

  /** The stairs of the grid go; the ring starts straight above the city, so the marks stand alike everywhere. */
  private smooth(loop: readonly Point[]): Point[] {
    let pts: readonly Point[] = loop;
    for (let k = 0; k < 3; k++) {
      const from = pts;
      const n = from.length;
      pts = from.map((p, i) => {
        const [a, b] = [from[(i + n - 1) % n] as Point, from[(i + 1) % n] as Point];
        return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
      });
    }
    const off = (p: Point): number => (p.y > this.city.y ? 1e6 : 0) + Math.abs(p.x - this.city.x);
    let first = 0;
    pts.forEach((p, i) => {
      if (off(p) < off(pts[first] as Point)) first = i;
    });
    return [...pts.slice(first), ...pts.slice(0, first)].filter((_, i) => i % 2 === 0);
  }

  /**
   * Where the seal may stand on the line `inset` units inside, the best place first: above the city, off its
   * roads, and far off `busy`, the ways the enemy comes by (radians), where the line-ups stand. The same as
   * long as the enemy comes by the same ways.
   */
  spots(inset: number, busy: readonly number[]): readonly Point[] {
    const key = `${String(inset)}|${busy.map((way) => way.toFixed(2)).join()}`;
    if (this.ranked?.key === key) return this.ranked.spots;
    const ring = this.line(inset)[0];
    if (ring === undefined) return [];
    /** How far off the nearest of these ways a place is, on their side of the city. */
    const off = (ways: readonly number[], way: number, far: number): number =>
      Math.min(
        999,
        ...ways.map((w) => (turnOf(way, w) < Math.PI / 2 ? Math.sin(turnOf(way, w)) * far : 999)),
      );
    const spots = Array.from({ length: SPOTS }, (_, i) => {
      const { at } = ringPoint(ring, (i * ring.length) / SPOTS);
      const way = Math.atan2(at.y - this.city.y, at.x - this.city.x);
      const far = Math.hypot(at.x - this.city.x, at.y - this.city.y);
      const cost =
        turnOf(way, -Math.PI / 2) * 0.6 +
        Math.max(0, 1 - off(this.roads, way, far) / 45) * 2 +
        Math.max(0, 1 - off(busy, way, far) / 130) * 9 +
        Math.max(0, 1 - far / 75) * 6;
      return { at, cost };
    })
      .sort((a, b) => a.cost - b.cost)
      .map((spot) => spot.at);
    this.ranked = { key, spots };
    return spots;
  }
}

/** The land of the place `id`, from the territory of its map. */
export function capitalLandOf(
  { nodes, edges }: MapFile,
  id: number,
  territory: { readonly cells: readonly (readonly Point[])[]; readonly edges: readonly CellEdge[] },
): CapitalLand {
  const city = nodes[id] ?? { x: 0, y: 0 };
  const roads = edges.flatMap(({ a, b }) => {
    const far = a === id ? nodes[b] : b === id ? nodes[a] : undefined;
    return far === undefined ? [] : [Math.atan2(far.y - city.y, far.x - city.x)];
  });
  const border = territory.edges.filter((edge) => edge.cell === id);
  return new CapitalLand(territory.cells[id] ?? [], border, city, roads);
}

/** The point of a ring at `s` along it, and the way it runs there. */
export function ringPoint(ring: Ring, s: number): { at: Point; dir: Point } {
  const d = ((s % ring.length) + ring.length) % ring.length;
  let lo = 0;
  let hi = ring.pts.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((ring.along[mid] as number) <= d) lo = mid;
    else hi = mid;
  }
  const p = ring.pts[lo] as Point;
  const q = ring.pts[(lo + 1) % ring.pts.length] as Point;
  const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const dir = { x: (q.x - p.x) / length, y: (q.y - p.y) / length };
  const k = d - (ring.along[lo] as number);
  return { at: { x: p.x + dir.x * k, y: p.y + dir.y * k }, dir };
}

/** The ring from `from` to `to` along it (`to` may run past its start). */
export function ringPart(ring: Ring, from: number, to: number): Point[] {
  const out = [ringPoint(ring, from).at];
  for (let turn = Math.floor(from / ring.length); turn * ring.length < to; turn++)
    ring.pts.forEach((p, i) => {
      const s = turn * ring.length + (ring.along[i] as number);
      if (s > from && s < to) out.push(p);
    });
  out.push(ringPoint(ring, to).at);
  return out;
}

/** The way along a ring to the point of it nearest to `p`. */
export function nearestOn(ring: Ring, p: Point): number {
  let best = { d: Infinity, s: 0 };
  ring.pts.forEach((a, i) => {
    const b = ring.pts[(i + 1) % ring.pts.length] as Point;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const length2 = dx * dx + dy * dy || 1;
    const k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
    const d = Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
    if (d < best.d) best = { d, s: (ring.along[i] as number) + k * Math.sqrt(length2) };
  });
  return best.s;
}
