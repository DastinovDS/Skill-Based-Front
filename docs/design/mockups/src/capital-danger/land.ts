/**
 * The land of the capital and the line the sign runs along: everywhere `inset` units inside its border,
 * clear of the owner's band, of both players' border lines and of the road forts, which all lie on it.
 *
 * The line is a contour of the distance to the border, so it has no spikes and no crossings however the
 * coast runs. The distances are computed once for a match (the land never changes); a contour, when the
 * zoom changes the inset. Pure functions, no PixiJS.
 */
import type { Point } from '@client/render/camera.ts';
import type { CellEdge } from '@client/render/regionLayout.ts';
import { insidePolygon } from '@client/render/territory.ts';

/** The grid of the distances, world units. */
const STEP = 4;

/** A closed line with the way along it. */
export interface Ring {
  readonly pts: readonly Point[];
  /** The way from the first point to each point, and all of it (the last entry closes the ring). */
  readonly along: readonly number[];
  readonly length: number;
}

function ringOf(pts: readonly Point[]): Ring {
  const along = [0];
  for (let i = 1; i <= pts.length; i++) {
    const [p, q] = [pts[i - 1] as Point, pts[i % pts.length] as Point];
    along.push((along[i - 1] as number) + Math.hypot(q.x - p.x, q.y - p.y));
  }
  return { pts, along, length: along[pts.length] as number };
}

const areaOf = (pts: readonly Point[]): number => {
  let sum = 0;
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length] as Point;
    sum += p.x * q.y - q.x * p.y;
  });
  return sum / 2;
};

function holds(ring: Ring, p: Point): boolean {
  let inside = false;
  ring.pts.forEach((a, i) => {
    const b = ring.pts[(i + 1) % ring.pts.length] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < a.x + ((p.y - a.y) * (b.x - a.x)) / (b.y - a.y)) inside = !inside;
  });
  return inside;
}

/** The angle between two ways. */
const turnOf = (a: number, b: number): number => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

export class Land {
  readonly box: { x0: number; y0: number; x1: number; y1: number };
  private readonly field: Float32Array;
  private readonly w: number;
  private readonly h: number;
  private readonly rings = new Map<number, readonly Ring[]>();
  private readonly places = new Map<boolean, readonly Point[]>();

  constructor(
    cell: readonly Point[],
    edges: readonly CellEdge[],
    /** The city in it, and the ways its roads leave it (radians). */
    readonly city: Point,
    readonly roads: readonly number[],
  ) {
    const xs = cell.map((p) => p.x);
    const ys = cell.map((p) => p.y);
    this.box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
    this.w = Math.ceil((this.box.x1 - this.box.x0) / STEP) + 3;
    this.h = Math.ceil((this.box.y1 - this.box.y0) / STEP) + 3;
    this.field = new Float32Array(this.w * this.h);
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const p = this.point(i, j);
        let d = Infinity;
        for (const { a, b } of edges) {
          const [dx, dy] = [b.x - a.x, b.y - a.y];
          const k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          d = Math.min(d, Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy));
        }
        this.field[j * this.w + i] = insidePolygon(cell, p) ? d : -d;
      }
    }
  }

  private point(i: number, j: number): Point {
    return { x: this.box.x0 + (i - 1) * STEP, y: this.box.y0 + (j - 1) * STEP };
  }

  /** The line `inset` units inside the border; clockwise on the screen; a pond in the land gets none. */
  line(inset: number): readonly Ring[] {
    const key = Math.round(inset * 4) / 4;
    const known = this.rings.get(key);
    if (known !== undefined) return known;
    const { w, h, field } = this;
    const at = (i: number, j: number): number => (field[j * w + i] as number) - key;
    // Marching squares: a piece of the line per square, the inside on its right; then joined by their ends.
    const next = new Map<number, number>();
    const where = new Map<number, Point>();
    const cut = (i: number, j: number, down: boolean): number => {
      const id = (j * w + i) * 2 + (down ? 1 : 0);
      if (!where.has(id)) {
        const [i2, j2] = down ? [i, j + 1] : [i + 1, j];
        const k = at(i, j) / (at(i, j) - at(i2, j2));
        const [p, q] = [this.point(i, j), this.point(i2, j2)];
        where.set(id, { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k });
      }
      return id;
    };
    for (let j = 0; j + 1 < h; j++) {
      for (let i = 0; i + 1 < w; i++) {
        const [a, b, c, d] = [at(i, j) > 0, at(i + 1, j) > 0, at(i + 1, j + 1) > 0, at(i, j + 1) > 0];
        const sides = [
          { on: a !== b, enter: b && !a, id: () => cut(i, j, false) },
          { on: b !== c, enter: c && !b, id: () => cut(i + 1, j, true) },
          { on: c !== d, enter: d && !c, id: () => cut(i, j + 1, false) },
          { on: d !== a, enter: a && !d, id: () => cut(i, j, true) },
        ].filter((s) => s.on);
        for (let k = 0; k < sides.length; k++) {
          const s = sides[k];
          if (s === undefined || !s.enter) continue;
          const t = sides[(k + 1) % sides.length];
          if (t !== undefined) next.set(t.id(), s.id());
        }
      }
    }
    const loops: Point[][] = [];
    while (next.size > 0) {
      const loop: Point[] = [];
      let id = next.keys().next().value as number;
      for (let to = next.get(id); to !== undefined; to = next.get(id)) {
        next.delete(id);
        loop.push(where.get(id) as Point);
        id = to;
      }
      loops.push(loop);
    }
    const turn = Math.sign(areaOf(loops.reduce((x, y) => (Math.abs(areaOf(y)) > Math.abs(areaOf(x)) ? y : x), [] as Point[])));
    const rings = loops.filter((l) => areaOf(l) * turn > 1500).map((l) => ringOf(this.smooth(turn < 0 ? l.reverse() : l)));
    this.rings.set(key, rings);
    return rings;
  }

  /**
   * Where one large mark stands on the line, the best place first: above the city, away from its roads,
   * where the fights are; `level`: where the line runs level, for a word. The same for the whole match.
   */
  spots(inset: number, level: boolean): readonly Point[] {
    const known = this.places.get(level);
    if (known !== undefined) return known;
    const ring = this.line(inset)[0];
    if (ring === undefined) return [];
    const all = Array.from({ length: 160 }, (_, i) => {
      const s = (i * ring.length) / 160;
      const { at } = ringPoint(ring, s);
      // How much of the breadth of a word (92) the line gives here: little on a slope and in a tip.
      const flat = Math.abs(ringPoint(ring, s + 46).at.x - ringPoint(ring, s - 46).at.x) / 92;
      const way = Math.atan2(at.y - this.city.y, at.x - this.city.x);
      // Off every road by the breadth of a line-up.
      const off = Math.min(...this.roads.map((r) => (turnOf(way, r) < Math.PI / 2 ? Math.sin(turnOf(way, r)) * Math.hypot(at.x - this.city.x, at.y - this.city.y) : 999)));
      const cost = turnOf(way, -Math.PI / 2) * 0.6 + Math.max(0, 1 - off / (level ? 120 : 85)) * 3 + (level ? (1 - flat) * 3 : 0);
      if (!level) return { at, cost };
      const put = this.inwards(ring, at);
      // Not on the city, its marks and its name.
      const [x, y] = [put.at.x - this.city.x, put.at.y - this.city.y];
      const onCity = Math.abs(x) < 46 + 62 && y > -58 && y < 66;
      return { at: put.at, cost: cost + put.moved / 30 + (onCity ? 8 : 0) };
    });
    const out = all.sort((a, b) => a.cost - b.cost).map((x) => x.at);
    this.places.set(level, out);
    return out;
  }

  /** A word moves in from a sloping line until its plate (92 by 22) is inside it, clear of the border. */
  private inwards(ring: Ring, at: Point): { at: Point; moved: number } {
    const [dx, dy] = [this.city.x - at.x, this.city.y - at.y];
    const far = Math.hypot(dx, dy) || 1;
    for (let d = 0; d <= 44; d += 2) {
      const p = { x: at.x + (dx / far) * d, y: at.y + (dy / far) * d };
      if ([-46, 46].every((x) => [-6, 6].every((y) => holds(ring, { x: p.x + x, y: p.y + y })))) return { at: p, moved: d };
    }
    return { at, moved: 90 };
  }

  /** The stairs of the grid go; the ring starts straight above the city, so the marks stand alike everywhere. */
  private smooth(loop: readonly Point[]): Point[] {
    let pts = [...loop];
    for (let k = 0; k < 3; k++)
      pts = pts.map((p, i) => {
        const [a, b] = [pts[(i + pts.length - 1) % pts.length] as Point, pts[(i + 1) % pts.length] as Point];
        return { x: (a.x + 2 * p.x + b.x) / 4, y: (a.y + 2 * p.y + b.y) / 4 };
      });
    let first = 0;
    pts.forEach((p, i) => {
      const q = pts[first] as Point;
      const off = (r: Point): number => (r.y > this.city.y ? 1e6 : 0) + Math.abs(r.x - this.city.x);
      if (off(p) < off(q)) first = i;
    });
    return [...pts.slice(first), ...pts.slice(0, first)].filter((_, i) => i % 2 === 0);
  }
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
  const [p, q] = [ring.pts[lo] as Point, ring.pts[(lo + 1) % ring.pts.length] as Point];
  const len = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const k = (d - (ring.along[lo] as number)) / len;
  return { at: { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }, dir: { x: (q.x - p.x) / len, y: (q.y - p.y) / len } };
}

/** The ring from `from` to `to` along it (`to` may run past its start). */
export function ringPart(ring: Ring, from: number, to: number): Point[] {
  const out = [ringPoint(ring, from).at];
  const n = ring.pts.length;
  for (let turn = Math.floor(from / ring.length); turn * ring.length < to; turn++)
    for (let i = 0; i < n; i++) {
      const s = turn * ring.length + (ring.along[i] as number);
      if (s > from && s < to) out.push(ring.pts[i] as Point);
    }
  out.push(ringPoint(ring, to).at);
  return out;
}

/** The way along a ring to the point of it nearest to `p`. */
export function nearestOn(ring: Ring, p: Point): number {
  let best = { d: Infinity, s: 0 };
  ring.pts.forEach((a, i) => {
    const b = ring.pts[(i + 1) % ring.pts.length] as Point;
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy);
    if (d < best.d) best = { d, s: (ring.along[i] as number) + k * Math.hypot(dx, dy) };
  });
  return best.s;
}

/** Where the roads of the city cross a ring. */
export function crossings(ring: Ring, city: Point, roads: readonly number[]): number[] {
  const out: number[] = [];
  ring.pts.forEach((a, i) => {
    const b = ring.pts[(i + 1) % ring.pts.length] as Point;
    for (const r of roads) {
      const n = { x: -Math.sin(r), y: Math.cos(r) };
      const [da, db] = [(a.x - city.x) * n.x + (a.y - city.y) * n.y, (b.x - city.x) * n.x + (b.y - city.y) * n.y];
      if (da > 0 === db > 0) continue;
      const k = da / (da - db);
      const p = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      if ((p.x - city.x) * Math.cos(r) + (p.y - city.y) * Math.sin(r) > 0) out.push((ring.along[i] as number) + k * Math.hypot(b.x - a.x, b.y - a.y));
    }
  });
  return out;
}
