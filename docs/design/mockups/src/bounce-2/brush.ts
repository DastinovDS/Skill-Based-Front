/** Drawing in the frame of a helmet that goes home: `f` along its way home, `s` to the side that lies higher. */
import type { Graphics } from 'pixi.js';
import { CASING, INK } from '@client/render/style.ts';
import { pathLength, pointAlong, slicePath } from '@client/render/casedArrow.ts';

export interface Frame {
  readonly x: number;
  readonly y: number;
  /** The helmet as drawn, px. */
  readonly w: number;
  readonly k: number;
  readonly home: number;
  /** From the middle of the helmet to the edge of the city it goes home to, px. */
  readonly room: number;
  /** The part done of a movement that starts `from` ticks after the turn and takes `ticks`. */
  readonly q: (from: number, ticks: number) => number;
  readonly color: number;
  readonly foe: number;
  readonly own: boolean;
  readonly city: { readonly x: number; readonly y: number; readonly r: number };
}
export interface P {
  readonly x: number;
  readonly y: number;
}

export interface Head {
  readonly length: number;
  readonly half: number;
}
export interface Ink {
  readonly fill: number;
  readonly edge?: number;
  readonly casing?: number;
  readonly alpha?: number;
}

export class Brush {
  private readonly c: number;
  private readonly n: number;
  private readonly up: number;
  constructor(
    readonly g: Graphics,
    private readonly o: { readonly x: number; readonly y: number; readonly home: number; readonly k: number },
    readonly alpha: number,
    /** -1: the other side, where the higher one is taken. */
    side: 1 | -1 = 1,
  ) {
    [this.c, this.n] = [Math.cos(o.home), Math.sin(o.home)];
    // The side that lies higher; on an upright road the right one.
    this.up = side * (Math.abs(this.c) < 0.2 ? (this.n > 0 ? -1 : 1) : this.c > 0 ? -1 : 1);
  }

  /** From the frame to the map, px. */
  at(p: P): P {
    const s = p.y * this.up;
    return { x: this.o.x + this.c * p.x - this.n * s, y: this.o.y + this.n * p.x + this.c * s };
  }
  flat(points: readonly P[]): number[] {
    return points.flatMap((p) => {
      const q = this.at(p);
      return [q.x, q.y];
    });
  }

  shape(points: readonly P[], ink: Ink): void {
    const { k } = this.o;
    const alpha = this.alpha * (ink.alpha ?? 1);
    const pts = this.flat(points);
    this.g.poly(pts).stroke({ width: (ink.casing ?? 3.4) * k, color: CASING, alpha, join: 'round' });
    this.g.poly(pts).fill({ color: ink.fill, alpha });
    if (ink.edge !== undefined) this.g.poly(pts).stroke({ width: Math.max(1, ink.edge * k), color: INK, alpha, join: 'miter' });
  }

  line(points: readonly P[], width: number, color: number, alpha = 1, cap: 'butt' | 'round' = 'butt'): void {
    const [a, ...rest] = points.map((p) => this.at(p));
    if (a === undefined || rest.length === 0) return;
    this.g.moveTo(a.x, a.y);
    for (const p of rest) this.g.lineTo(p.x, p.y);
    this.g.stroke({ width: width * this.o.k, color, alpha: this.alpha * alpha, cap, join: 'round' });
  }
}

/** An arc round the helmet, from angle `a` to `b` (0: home, a quarter: the higher side, a half: the city). */
export function arc(r: number, a: number, b: number, ry = r): P[] {
  const n = Math.max(2, Math.ceil(Math.abs(b - a) / 0.09));
  return Array.from({ length: n + 1 }, (_, i) => {
    const at = a + ((b - a) * i) / n;
    return { x: Math.cos(at) * r, y: Math.sin(at) * ry };
  });
}

/** The part `from`..`to` (0..1) of a path. */
export function cut(path: readonly P[], from: number, to: number): P[] {
  const l = pathLength(path);
  return slicePath(path, l * from, l * to);
}

/** A body along `path` whose half width goes from `a` to `b` (`bend`: how late it grows), with a head at its end. */
export function arrow(path: readonly P[], a: number, b: number, head: Head | null, bend = 1): P[] {
  const l = pathLength(path);
  const neck = head === null ? l : Math.max(0.01, l - head.length * 0.8);
  const n = Math.max(4, Math.ceil(neck / 3));
  const left: P[] = [];
  const right: P[] = [];
  for (let i = 0; i <= n; i++) {
    const d = (neck * i) / n;
    const { at, dir } = pointAlong(path, d);
    const w = a + (b - a) * (i / n) ** bend;
    left.push({ x: at.x - dir.y * w, y: at.y + dir.x * w });
    right.push({ x: at.x + dir.y * w, y: at.y - dir.x * w });
  }
  if (head === null) return [...left, ...right.reverse()];
  const end = pointAlong(path, l);
  const { x: ux, y: uy } = end.dir;
  const base = { x: end.at.x - ux * head.length, y: end.at.y - uy * head.length };
  return [...left, { x: base.x - uy * head.half, y: base.y + ux * head.half }, end.at, { x: base.x + uy * head.half, y: base.y - ux * head.half }, ...right.reverse()];
}
export { pathLength, pointAlong };
