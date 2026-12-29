/**
 * The lines the sign is laid on, css px of the screen: the ring in the land of the capital and the frame
 * of the screen. Both are walked by the way along them, so a dash or a star keeps its place on the map
 * while the camera moves. Pure functions, no PixiJS.
 */
import type { Point } from '@client/render/camera.ts';
import { ringPart, ringPoint, type Ring } from './land.ts';

export type Span = readonly [number, number];
export interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Track {
  readonly length: number;
  part(from: number, to: number): Point[];
  point(s: number): { at: Point; dir: Point };
}

/** The camera: a world point `p` is on the screen at `x + p.x * zoom`, `y + p.y * zoom`. */
export interface Camera {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export function ringTrack(ring: Ring, cam: Camera): Track {
  const place = (p: Point): Point => ({ x: cam.x + p.x * cam.zoom, y: cam.y + p.y * cam.zoom });
  return {
    length: ring.length * cam.zoom,
    part: (a, b) => ringPart(ring, a / cam.zoom, b / cam.zoom).map(place),
    point: (s) => {
      const { at, dir } = ringPoint(ring, s / cam.zoom);
      return { at: place(at), dir };
    },
  };
}

/** The frame of the screen, clockwise from the upper left corner. */
export function rectTrack(r: Rect): Track {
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
        for (const c of corners) if (turn * length + c > a && turn * length + c < b) out.push(point(c).at);
      out.push(point(b).at);
      return out;
    },
  };
}

/** Where on the frame a point of it lies. */
export function onRect(r: Rect, p: Point): number {
  const [w, h] = [r.x1 - r.x0, r.y1 - r.y0];
  const eps = 0.01;
  if (Math.abs(p.y - r.y0) < eps) return p.x - r.x0;
  if (Math.abs(p.x - r.x1) < eps) return w + p.y - r.y0;
  if (Math.abs(p.y - r.y1) < eps) return w + h + r.x1 - p.x;
  return 2 * w + h + r.y1 - p.y;
}

/** Where the way from the middle of the screen to `to` leaves the frame. */
export function exitOf(r: Rect, to: Point): Point {
  const m = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  const d = { x: to.x - m.x, y: to.y - m.y };
  const k = Math.min(d.x === 0 ? Infinity : (r.x1 - r.x0) / 2 / Math.abs(d.x), d.y === 0 ? Infinity : (r.y1 - r.y0) / 2 / Math.abs(d.y));
  const sideways = (r.x1 - r.x0) / 2 / Math.abs(d.x || 1e-9) <= (r.y1 - r.y0) / 2 / Math.abs(d.y || 1e-9);
  return sideways ? { x: d.x < 0 ? r.x0 : r.x1, y: m.y + d.y * k } : { x: m.x + d.x * k, y: d.y < 0 ? r.y0 : r.y1 };
}

const inside = (r: Rect, p: Point): boolean => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1;

/** What of a ring is on the screen: the stretches of the ring in `r`, and those of the frame in the land. */
export function clipRing(ring: Ring, cam: Camera, r: Rect): { ring: Span[]; frame: Span[]; full: boolean } {
  const pts = ring.pts.map((p) => ({ x: cam.x + p.x * cam.zoom, y: cam.y + p.y * cam.zoom }));
  const n = pts.length;
  const cuts: { s: number; u: number; into: boolean }[] = [];
  for (let i = 0; i < n; i++) {
    const [p, q] = [pts[i] as Point, pts[(i + 1) % n] as Point];
    // Liang-Barsky: the part of the segment in the frame.
    let [k0, k1] = [0, 1];
    const d = { x: q.x - p.x, y: q.y - p.y };
    for (const [a, b] of [[-d.x, p.x - r.x0], [d.x, r.x1 - p.x], [-d.y, p.y - r.y0], [d.y, r.y1 - p.y]] as const) {
      if (a === 0) {
        if (b < 0) k0 = 2;
      } else if (a < 0) k0 = Math.max(k0, b / a);
      else k1 = Math.min(k1, b / a);
    }
    if (k0 >= k1) continue;
    const len = Math.hypot(d.x, d.y);
    const s = (ring.along[i] as number) * cam.zoom;
    const at = (k: number): number => onRect(r, { x: p.x + d.x * k, y: p.y + d.y * k });
    if (k0 > 0) cuts.push({ s: s + k0 * len, u: at(k0), into: true });
    if (k1 < 1) cuts.push({ s: s + k1 * len, u: at(k1), into: false });
  }
  const length = ring.length * cam.zoom;
  const all = 2 * (r.x1 - r.x0 + r.y1 - r.y0);
  if (cuts.length === 0) {
    if (inside(r, pts[0] as Point)) return { ring: [[0, length]], frame: [], full: true };
    const m = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
    return { ring: [], frame: holds(pts, m) ? [[0, all]] : [], full: false };
  }
  const spans: Span[] = [];
  cuts.forEach((c, i) => {
    if (!c.into) return;
    const out = cuts[(i + 1) % cuts.length] as (typeof cuts)[number];
    spans.push([c.s, out.s > c.s ? out.s : out.s + length]);
  });
  // Along the frame, clockwise: the land begins where the ring leaves the screen or comes in; its inside is told by a look.
  const us = cuts.map((c) => c.u).sort((a, b) => a - b);
  const track = rectTrack(r);
  const frame: Span[] = [];
  us.forEach((u, i) => {
    const v = i + 1 < us.length ? (us[i + 1] as number) : (us[0] as number) + all;
    if (v - u > 0.5 && holds(pts, track.point((u + v) / 2).at)) frame.push([u, v]);
  });
  return { ring: spans, frame, full: false };
}

function holds(pts: readonly Point[], p: Point): boolean {
  let on = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [a, b] = [pts[i] as Point, pts[j] as Point];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on;
  }
  return on;
}

/**
 * The dashes between marks: `marks` sorted along a line `length` long, each keeps `clear` free on both
 * sides. The dashes of a stretch come out even, so it begins and ends with a whole one. `gap` 0: unbroken.
 */
export function dashes(marks: readonly number[], length: number, clear: number, dash: number, gap: number): Span[] {
  const out: Span[] = [];
  marks.forEach((m, i) => {
    const a = m + clear;
    const b = (i + 1 < marks.length ? (marks[i + 1] as number) : (marks[0] as number) + length) - clear;
    out.push(...evenly(a, b, dash, gap));
  });
  return out;
}

export function evenly(a: number, b: number, dash: number, gap: number): Span[] {
  if (b - a < 2) return [];
  if (gap < 0.5) return [[a, b]];
  const n = Math.max(1, Math.round((b - a + gap) / (dash + gap)));
  const step = (b - a + gap) / n;
  return Array.from({ length: n }, (_, k) => [a + k * step, a + k * step + step - gap] as const);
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
