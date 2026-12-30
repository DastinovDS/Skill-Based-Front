/**
 * Draws the outline 3 Rays (#1089, ui-style 92) along a path: a fine rule with burin strokes off it into the
 * land, as hills are hatched. Broken, with strokes all alike: they are coming; whole, long and short in
 * turn: they are fighting. The breadth comes from the pattern, never from a broad line.
 */
import type { GraphicsContext } from 'pixi.js';
import type { Point } from './camera.ts';
import { clamp, CUT, EDGE, fullness, mix, RAYS, signScale } from './capitalLayout.ts';
import { pieces, type Path, type rectPath, type Span, type Track } from './capitalTrack.ts';
import { CASING, DARK_PLATE, WARN } from './style.ts';

export interface Ink {
  /** 0: broken, 1: whole. */
  readonly solid: number;
  /** The beat, 0 to 1. */
  readonly beat: number;
  /** Device px a CSS px: no line is thinner than 1.3 of them. */
  readonly resolution: number;
  /** The scale of the pattern on the map; the lines keep their weight. */
  readonly scale: number;
  /** 0: on the map, 1: at the edge of the screen. */
  readonly edge: number;
  /** The ends of the band at the edge, where it runs out; none round the land. */
  readonly ends?: Span;
}

const blend = (a: number, b: number, q: number): number =>
  [16, 8, 0].reduce((sum, s) => sum | (Math.round(mix((a >> s) & 255, (b >> s) & 255, q)) << s), 0);

/** The amber of the sign at this moment of the beat. */
export const amberAt = (beat: number): number => blend(WARN, 0xffffff, RAYS.light * beat);

const trace = (g: GraphicsContext, track: Track, spans: readonly Span[]): void => {
  for (const [a, b] of spans) {
    if (b - a < 1.5) continue;
    track.part(a, b).forEach((p, i) => {
      if (i === 0) g.moveTo(p.x, p.y);
      else g.lineTo(p.x, p.y);
    });
  }
};

function sizes(ink: Ink) {
  const { map, edge } = RAYS;
  const of = (key: 'depth' | 'pitch'): number => mix(map[key] * ink.scale, edge[key], ink.edge);
  const line = (at: typeof map | typeof edge): number =>
    mix(at.line.coming, at.line.fighting, ink.solid);
  return {
    line: Math.max(1.3 / ink.resolution, mix(line(map), line(edge), ink.edge)),
    depth: of('depth'),
    pitch: of('pitch'),
  };
}

/** One stroke: a thin wedge from the rule into the land, square to it. */
function stroke(path: Path, s: number, foot: number, length: number): Point[] {
  const { at } = path.point(s);
  // Over a little of the path, so neighbours on a bend do not cross.
  const [p, q] = [path.point(s - 5).at, path.point(s + 5).at];
  const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
  const tip = { x: at.x - d.y * length, y: at.y + d.x * length };
  const w = foot / 2;
  return [
    { x: at.x - d.x * w, y: at.y - d.y * w },
    { x: at.x + d.x * w, y: at.y + d.y * w },
    { x: tip.x + d.x * 0.3, y: tip.y + d.y * 0.3 },
    { x: tip.x - d.x * 0.3, y: tip.y - d.y * 0.3 },
  ];
}

/** The ground is darker far out, where the lines are the weakest against the terrain. */
const bedAt = (scale: number): number =>
  mix(CUT.bed, CUT.farBed, clamp((1 - scale) / (1 - signScale(0))));

/** The outline along the stretches `runs` of `path`. */
export function drawRays(g: GraphicsContext, path: Path, runs: readonly Span[], ink: Ink): void {
  const { line, depth, pitch } = sizes(ink);
  const { solid, beat, edge, ends } = ink;
  const { on, off } = RAYS.piece;
  /** The gaps close from the end of each piece on, and its strokes with them. */
  const long = on + off * solid;
  const parts: Span[] = [];
  const marks: { readonly s: number; readonly even: boolean }[] = [];
  for (const run of runs) {
    if (run[1] - run[0] < 8) continue;
    const closed = run[1] - run[0] > path.length - 0.01;
    const { starts, unit } = pieces(run, pitch, RAYS.piece, closed);
    const reach = (k: number): number => (closed || k + 1 < starts.length ? long : on);
    if (solid === 1) parts.push(run);
    starts.forEach((s, k) => {
      if (solid < 1) parts.push([s, s + reach(k) * unit]);
      for (let i = 0; i <= Math.min(reach(k), on + off - 1); i++)
        marks.push({ s: s + i * unit, even: i % 2 === 0 });
    });
  }
  const seen = path.cut(parts);
  if (ends === undefined) {
    // The ground under the outline, a little darker: it holds the lines on snow and on a bright field.
    const bed = path.inner(depth * 0.4, seen);
    trace(g, bed.track, bed.spans);
    g.stroke({ width: depth * 0.8 + 5, color: CASING, alpha: bedAt(ink.scale), join: 'round' });
  }
  const { stroke: size, grow } = RAYS;
  const strokes = marks
    .filter(({ s }) => path.cut([[s - 1, s + 1]]).length > 0)
    .map(({ s, even }) => {
      const share = mix(size.coming, even ? size.long : size.short, solid);
      const full = ends === undefined ? 1 : mix(1, 0.35 + 0.65 * fullness(s, ...ends), edge);
      return stroke(path, s, line * 1.25, share * depth * full * (1 + grow * beat));
    });
  const color = amberAt(beat);
  const alpha = 0.86 + 0.14 * beat;
  if (strokes.length > 0) {
    for (const s of strokes) g.poly(s);
    g.stroke({ width: 2 * CUT.side, color: CASING, alpha: CUT.stroke, join: 'miter' });
    for (const s of strokes) g.poly(s);
    g.fill({ color, alpha });
  }
  if (!seen.some(([a, b]) => b - a >= 1.5)) return;
  trace(g, path, seen);
  g.stroke({ width: line + 2 * CUT.side, color: CASING, alpha: CUT.rule * alpha, join: 'round' });
  trace(g, path, seen);
  g.stroke({ width: line, color, alpha, join: 'round' });
}

/** The dark plate under the band at the edge from `a` to `b`, running out to its ends; `far`: its weight. */
export function drawPlate(
  g: GraphicsContext,
  path: ReturnType<typeof rectPath>,
  [a, b]: Span,
  far: number,
): void {
  const depth = RAYS.edge.depth + 4;
  const steps = Math.max(8, Math.round((b - a) / 8));
  const row = Array.from({ length: steps + 1 }, (_, i) => a + ((b - a) * i) / steps);
  // The corners of the frame between the ends, so the plate goes round them.
  const corners = path.corners.flatMap((c) => [c - path.length, c, c + path.length]);
  row.push(...corners.filter((c) => c > a && c < b));
  row.sort((x, y) => x - y);
  const inner = row.map((s) => path.place(-EDGE.air + (depth + EDGE.air) * fullness(s, a, b), s));
  const outer = row.map((s) => path.place(-EDGE.air, s));
  g.poly([...outer, ...inner.reverse()]).fill({
    color: DARK_PLATE,
    alpha: CUT.edgeBed * clamp(far),
  });
}
