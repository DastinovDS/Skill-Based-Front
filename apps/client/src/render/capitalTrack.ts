/**
 * The lines the sign of the own capital in danger is laid on (#1089): the ring in its land and the frame of
 * the screen. Both are walked by the way along them, clockwise, so a dash keeps its place on the map while
 * the camera moves. CSS px of the screen. Pure, no PixiJS.
 */
import type { Point } from './camera.ts';
import { nearestOn, ringPart, ringPoint, type CapitalLand, type Ring } from './capitalLand.ts';
import type { Box } from './lineWait.ts';

export type Span = readonly [number, number];

/** The camera: a world point `p` is on the screen at `x + p.x * zoom`, `y + p.y * zoom`. */
export interface Eye {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export interface Track {
  readonly length: number;
  part(from: number, to: number): Point[];
  point(s: number): { readonly at: Point; readonly dir: Point };
}

/** A line an outline is laid on, with the line beside it. */
export interface Path extends Track {
  /** The stretches `what` of the line `off` px further in, what of them is to be seen. */
  inner(off: number, what: readonly Span[]): { readonly track: Track; readonly spans: Span[] };
  /** What of these stretches is to be seen. */
  cut(what: readonly Span[]): readonly Span[];
}

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

export const shrink = (r: Box, d: number): Box => ({
  x0: r.x0 + d,
  y0: r.y0 + d,
  x1: r.x1 - d,
  y1: r.y1 - d,
});

export function ringTrack(ring: Ring, eye: Eye): Track {
  const place = (p: Point): Point => ({ x: eye.x + p.x * eye.zoom, y: eye.y + p.y * eye.zoom });
  return {
    length: ring.length * eye.zoom,
    part: (a, b) => ringPart(ring, a / eye.zoom, b / eye.zoom).map(place),
    point: (s) => {
      const { at, dir } = ringPoint(ring, s / eye.zoom);
      return { at: place(at), dir };
    },
  };
}

/** The frame of the screen from its upper left corner. */
export function rectTrack(r: Box): Track {
  const [w, h] = [r.x1 - r.x0, r.y1 - r.y0];
  const corners = [0, w, w + h, 2 * w + h];
  const length = 2 * (w + h);
  const point = (s: number): { at: Point; dir: Point } => {
    const d = ((s % length) + length) % length;
    if (d < w) return { at: { x: r.x0 + d, y: r.y0 }, dir: { x: 1, y: 0 } };
    if (d < w + h) return { at: { x: r.x1, y: r.y0 + d - w }, dir: { x: 0, y: 1 } };
    if (d < 2 * w + h) return { at: { x: r.x1 - (d - w - h), y: r.y1 }, dir: { x: -1, y: 0 } };
    return { at: { x: r.x0, y: r.y1 - (d - 2 * w - h) }, dir: { x: 0, y: -1 } };
  };
  return {
    length,
    point,
    part: (a, b) => {
      const out = [point(a).at];
      for (let turn = Math.floor(a / length); turn * length < b; turn++)
        for (const c of corners) {
          const s = turn * length + c;
          if (s > a && s < b) out.push(point(s).at);
        }
      out.push(point(b).at);
      return out;
    },
  };
}

/** Where along the frame a point of it lies. */
export function onRect(r: Box, p: Point): number {
  const [w, h] = [r.x1 - r.x0, r.y1 - r.y0];
  const eps = 0.01;
  if (Math.abs(p.y - r.y0) < eps) return p.x - r.x0;
  if (Math.abs(p.x - r.x1) < eps) return w + p.y - r.y0;
  if (Math.abs(p.y - r.y1) < eps) return w + h + r.x1 - p.x;
  return 2 * w + h + r.y1 - p.y;
}

/** Where the way from the middle of the screen to `to` leaves the frame. */
export function exitOf(r: Box, to: Point): Point {
  const middle = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  const [dx, dy] = [to.x - middle.x, to.y - middle.y];
  const kx = (r.x1 - r.x0) / 2 / Math.max(1e-9, Math.abs(dx));
  const ky = (r.y1 - r.y0) / 2 / Math.max(1e-9, Math.abs(dy));
  return kx <= ky
    ? { x: dx < 0 ? r.x0 : r.x1, y: middle.y + dy * kx }
    : { x: middle.x + dx * ky, y: dy < 0 ? r.y0 : r.y1 };
}

/** Whether a polygon holds a point. */
export function holds(pts: readonly Point[], p: Point): boolean {
  let on = false;
  let b = pts.at(-1);
  for (const a of pts) {
    if (b !== undefined && a.y > p.y !== b.y > p.y) {
      if (p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on;
    }
    b = a;
  }
  return on;
}

export interface Clip {
  /** The ring is all on the screen. */
  readonly whole: boolean;
  /** The stretches of the ring on the screen, and those of the frame that lie in the land. */
  readonly ring: readonly Span[];
  readonly frame: readonly Span[];
}

/** What of a ring is on the screen `r`. */
export function clipRing(ring: Ring, eye: Eye, r: Box): Clip {
  const pts = ring.pts.map((p) => ({ x: eye.x + p.x * eye.zoom, y: eye.y + p.y * eye.zoom }));
  const cuts: { readonly s: number; readonly u: number; readonly into: boolean }[] = [];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length] as Point;
    const [dx, dy] = [q.x - p.x, q.y - p.y];
    // Liang-Barsky: the part of the piece on the screen.
    let [k0, k1] = [0, 1];
    const sides = [
      [-dx, p.x - r.x0],
      [dx, r.x1 - p.x],
      [-dy, p.y - r.y0],
      [dy, r.y1 - p.y],
    ] as const;
    for (const [a, b] of sides) {
      if (a === 0) {
        if (b < 0) k0 = 2;
      } else if (a < 0) k0 = Math.max(k0, b / a);
      else k1 = Math.min(k1, b / a);
    }
    if (k0 >= k1) return;
    const s = (ring.along[i] as number) * eye.zoom;
    const length = Math.hypot(dx, dy);
    const cut = (k: number, into: boolean): void => {
      cuts.push({ s: s + k * length, u: onRect(r, { x: p.x + dx * k, y: p.y + dy * k }), into });
    };
    if (k0 > 0) cut(k0, true);
    if (k1 < 1) cut(k1, false);
  });
  const all = 2 * (r.x1 - r.x0 + r.y1 - r.y0);
  const length = ring.length * eye.zoom;
  const [first] = pts;
  if (cuts.length === 0) {
    if (first !== undefined && first.x > r.x0 && first.x < r.x1 && first.y > r.y0 && first.y < r.y1)
      return { whole: true, ring: [[0, length]], frame: [] };
    const middle = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
    return { whole: false, ring: [], frame: holds(pts, middle) ? [[0, all]] : [] };
  }
  const spans: Span[] = [];
  cuts.forEach((c, i) => {
    const out = cuts[(i + 1) % cuts.length];
    if (c.into && out !== undefined) spans.push([c.s, out.s > c.s ? out.s : out.s + length]);
  });
  // Along the frame: between two cuts all of it lies in the land or none.
  const track = rectTrack(r);
  const us = cuts.map((c) => c.u).sort((a, b) => a - b);
  const frame: Span[] = [];
  us.forEach((u, i) => {
    const v = us[i + 1] ?? (us[0] as number) + all;
    if (v - u > 0.5 && holds(pts, track.point((u + v) / 2).at)) frame.push([u, v]);
  });
  return { whole: false, ring: spans, frame };
}

/**
 * The strokes along the stretch from `a` to `b`, about `pitch` apart, in pieces of `on` spaces with `off`
 * spaces left out after each: the first piece begins at `a`, the last one ends at `b`. `closed`: the stretch
 * is a whole ring, a gap follows the last piece too.
 */
export function pieces(
  [a, b]: Span,
  pitch: number,
  { on, off }: { readonly on: number; readonly off: number },
  closed: boolean,
): { readonly starts: readonly number[]; readonly unit: number } {
  const all = on + off;
  const rest = closed ? 0 : off;
  const n = Math.max(1, Math.round(((b - a) / pitch + rest) / all));
  const unit = (b - a) / (n * all - rest);
  return { starts: Array.from({ length: n }, (_, k) => a + k * all * unit), unit };
}

/** The parts of `what` within `where`; both may run past the end of a closed line `length` long. */
export function within(what: readonly Span[], where: readonly Span[], length: number): Span[] {
  const out: Span[] = [];
  for (const [a, b] of what)
    for (const [c, d] of where)
      for (const turn of [-length, 0, length]) {
        const [lo, hi] = [Math.max(a, c + turn), Math.min(b, d + turn)];
        if (hi - lo > 1) out.push([lo, hi]);
      }
  return out;
}

/** How exact the line beside another one is, world units: the shade on it is soft, and every one is kept. */
const BESIDE = 2;

/** The ring `ring` in the land as a path; `inset`: how far it is inside the border, world units. */
export function ringPath(
  land: CapitalLand,
  ring: Ring,
  inset: number,
  eye: Eye,
  screen: Box,
  clip: Clip,
): Path {
  const track = ringTrack(ring, eye);
  return {
    ...track,
    cut: (what) => (clip.whole ? what : within(what, clip.ring, track.length)),
    inner: (off, what) => {
      const world = inset + Math.round(off / eye.zoom / BESIDE) * BESIDE;
      // The land may fall into parts further in: the longest line is the one beside this one.
      const line = land.line(world)[0] ?? ring;
      const beside = ringTrack(line, eye);
      const to = (s: number): number => {
        const { at } = ringPoint(ring, s / eye.zoom);
        return nearestOn(line, at) * eye.zoom;
      };
      const spans = what.map(([a, b]): Span => {
        // A whole turn stays a whole turn.
        if (b - a > track.length - 0.01) return [0, beside.length];
        const [c, d] = [to(a), to(b)];
        return [c, d < c - 0.01 ? d + beside.length : d];
      });
      if (clip.whole) return { track: beside, spans };
      const seen = clipRing(line, eye, shrink(screen, off));
      return { track: beside, spans: within(spans, seen.ring, beside.length) };
    },
  };
}

/** The frame `r` of the screen as a path; the line beside it is a smaller (`off < 0`: a larger) frame. */
export function rectPath(
  r: Box,
): Path & { readonly corners: readonly number[]; place(off: number, s: number): Point } {
  const track = rectTrack(r);
  const [w, h] = [r.x1 - r.x0, r.y1 - r.y0];
  const beside = (off: number) => {
    const i = shrink(r, off);
    const inside = rectTrack(i);
    const to = (s: number): number => {
      const { at } = track.point(s);
      const onto = (x: number, a: number, b: number, c: number, d: number): number =>
        off >= 0 ? clamp(x, c, d) : x <= a + 0.01 ? c : x >= b - 0.01 ? d : x;
      const p = { x: onto(at.x, r.x0, r.x1, i.x0, i.x1), y: onto(at.y, r.y0, r.y1, i.y0, i.y1) };
      // It may run past the corner where the frame begins.
      return Math.floor(s / track.length) * inside.length + onRect(i, p);
    };
    return { track: inside, to };
  };
  return {
    ...track,
    corners: [0, w, w + h, 2 * w + h],
    cut: (what) => what,
    inner: (off, what) => {
      const { track: inside, to } = beside(off);
      return { track: inside, spans: what.map(([a, b]): Span => [to(a), to(b)]) };
    },
    place: (off, s) => {
      const { track: inside, to } = beside(off);
      return inside.point(to(s)).at;
    },
  };
}
