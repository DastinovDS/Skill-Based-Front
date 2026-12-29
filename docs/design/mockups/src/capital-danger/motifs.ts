/**
 * The outlines of round 2 (#1089). Each is made of the lines the map is engraved with (1.1 to 1.9 px, the
 * border's own rule is 1.1) and gets its weight from their number and their pattern. All of them say the
 * same: broken, they are coming; whole, they are fighting. Pure drawing along a path.
 */
import type { Graphics } from 'pixi.js';
import type { Point } from '@client/render/camera.ts';
import { CASING } from '@client/render/style.ts';
import { CUT, OUTLINE } from './looks.ts';
import { evenly, type Span, type Track } from './track.ts';

export type MotifId = '1' | '2' | '3' | '4' | '5';

/** A line with the lines beside it: `inner(off)` runs `off` px further in, `to` tells where a place comes to
 * lie, `cut` leaves of it what is on the screen and in the land. */
export interface Path extends Track {
  inner(off: number): { track: Track; to: (s: number) => number; cut: (what: Span[]) => Span[] };
}

export interface Ink {
  readonly color: number;
  /** 0: broken, 1: whole. */
  readonly solid: number;
  /** The beat 0..1, `lag` parts of a period later. */
  readonly beat: (lag: number) => number;
  readonly res: number;
  /** The scale of the pattern; the lines keep their weight. */
  readonly k: number;
  /** 0 on the map, 1 at the edge of the screen. */
  readonly edge: number;
  /** The ends of the stretch at the edge, where it runs out by itself; none round the land. */
  readonly ends: Span | null;
  /** Whether a place belongs to the land on the screen. */
  readonly inside: (p: Point) => boolean;
  /** How full the outline is at a place: it runs out towards the ends of the stretch at the edge. */
  readonly full: (s: number) => number;
  /** What of a stretch is on the screen. */
  readonly cut: (what: readonly Span[]) => Span[];
}

const mix = (a: number, b: number, q: number): number => a + (b - a) * q;
const move = (g: Graphics, pts: readonly Point[]): void => {
  pts.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
};
/** Into the land, square to the way of the line (every path runs clockwise). */
const inward = (d: Point): Point => ({ x: -d.y, y: d.x });

/** The measures now: between those of the map and of the edge. */
function sizes(ink: Ink): { full: number; line: number; hair: number; depth: number; dash: number; gap: number } {
  const [m, e] = [OUTLINE.map, OUTLINE.edge];
  const of = (key: keyof typeof m, scaled: boolean): number => mix(m[key] * (scaled ? ink.k : 1), e[key], ink.edge);
  const thin = 1.3 / ink.res;
  return { full: of('full', false), line: Math.max(thin, of('line', false)), hair: Math.max(thin, of('hair', false)), depth: of('depth', true), dash: of('dash', true), gap: of('gap', true) };
}

/** The pieces of the stretches: broken with gaps, whole without. */
const pieces = (runs: readonly Span[], dash: number, gap: number, solid: number): Span[] => runs.flatMap(([a, b]) => evenly(a, b, dash, gap * (1 - solid)));

/** Fine lines along `path`, each with its dark sides. */
function rule(g: Graphics, path: Track, spans: readonly Span[], width: number, color: number, alpha: number): void {
  const all = spans.filter(([a, b]) => b - a > 1.5).map(([a, b]) => path.part(a, b));
  if (all.length === 0) return;
  for (const pts of all) move(g, pts);
  g.stroke({ width: width + 2 * CUT.side, color: CASING, alpha: CUT.alpha * alpha, join: 'round', cap: 'butt' });
  for (const pts of all) move(g, pts);
  g.stroke({ width, color, alpha, join: 'round', cap: 'butt' });
}

/** The ground under the outline, a little darker: it holds the lines on snow and on a bright field. */
function bed(g: Graphics, path: Path, spans: readonly Span[], depth: number, ink: Ink): void {
  // The stretch at the edge has its own.
  if (ink.ends !== null) return;
  const mid = within(path, depth / 2, ink.cut(spans));
  for (const [a, b] of mid.spans) if (b - a > 1) move(g, mid.track.part(a, b));
  g.stroke({ width: depth + 5, color: CASING, alpha: CUT.bed, join: 'round' });
}

/** The stretches `off` px further in; where the outline runs out by itself, a line ends sooner the further in it is. */
const within = (path: Path, off: number, spans: readonly Span[], ends: Span | null = null): { track: Track; spans: Span[] } => {
  const { track, to, cut } = path.inner(off);
  const short = ends === null ? spans : spans.map(([a, b]) => [Math.max(a, ends[0] + off * 4.4), Math.min(b, ends[1] - off * 4.4)] as const).filter(([a, b]) => b - a > 2);
  return {
    track,
    spans: cut(
      short.map(([a, b]) => {
        const [c, d] = [to(a), to(b)];
        return [c, d < c - 0.01 ? d + track.length : d] as const;
      }),
    ),
  };
};

/** 1: the neatline round a sheet of an atlas, here round the land: one full rule and two fine ones inside it; the
 * full one is fuller in a fight. */
function neatline(g: Graphics, path: Path, runs: readonly Span[], ink: Ink): void {
  const { full, hair, depth, dash, gap } = sizes(ink);
  const outer = full * mix(0.85, 1, ink.solid);
  const parts = pieces(runs, dash, gap, ink.solid);
  const reach = depth * (1 + 0.2 * ink.beat(0));
  bed(g, path, parts, reach, ink);
  const rules = [
    { off: 0, w: outer, a: 1 },
    { off: 0.6, w: hair, a: 1 },
    { off: 1, w: hair, a: 0.95 },
  ];
  rules.forEach(({ off, w, a }, i) => {
    const { track, spans } = within(path, off * reach, ink.cut(parts), ink.ends);
    rule(g, track, spans, w, ink.color, a * (0.9 + 0.1 * ink.beat(-0.16 * i)));
  });
}

/** 2: the owner's band, once more and in amber: a hatch on a rule; crossed and closed in a fight. */
function hatch(g: Graphics, path: Path, runs: readonly Span[], ink: Ink): void {
  const { line, hair, depth, dash, gap } = sizes(ink);
  const parts = ink.cut(pieces(runs, dash, gap, ink.solid)).filter(([a, b]) => b - a > 1);
  const deep = depth * mix(0.82, 1, ink.edge) * (0.96 + 0.2 * ink.beat(0));
  // The inner side: a line beside the outline; at the edge of the screen it runs out to the ends.
  const sides = parts.map(([a, b]) => {
    if (ink.ends === null) {
      const { track, spans } = within(path, deep, [[a, b]]);
      return spans[0] === undefined ? [] : track.part(...spans[0]);
    }
    const n = Math.max(2, Math.round((b - a) / 5));
    return Array.from({ length: n + 1 }, (_, i) => {
      const s = a + ((b - a) * i) / n;
      const { at, dir } = path.point(s);
      const [m, q] = [inward(dir), deep * mix(1, ink.full(s), ink.edge)];
      return { x: at.x + m.x * q, y: at.y + m.y * q };
    });
  });
  const areas = (): void => {
    parts.forEach(([a, b], i) => g.poly([...path.part(a, b), ...[...(sides[i] as Point[])].reverse()]));
  };
  areas();
  g.fill({ color: CASING, alpha: 0.62 });
  // The hatch leans against the outline, so it is as clear on every slope of the land.
  const deepAt = (s: number): number => deep * mix(1, ink.full(s), ink.edge);
  const strokes = (lean: number, width: number, alpha: number): void => {
    for (const [a, b] of parts) {
      const n = Math.max(1, Math.round((b - a) / mix(5.4 * ink.k, 6.6, ink.edge)));
      const reach = Math.min((b - a) / 2, deep * 0.42);
      for (let i = 0; i <= n; i++) {
        // The slant is cut off square at the ends of a piece.
        const s = a - reach + ((b - a + 2 * reach) * i) / n;
        const [s0, s1] = [s - lean * reach, s + lean * reach];
        const cut = (x: number): number => Math.min(1, Math.max(0, (x - s0) / (s1 - s0)));
        const [q0, q1] = [Math.min(cut(a), cut(b)), Math.max(cut(a), cut(b))];
        if (q1 - q0 < 0.05) continue;
        const at = (q: number): Point => {
          const x = s0 + (s1 - s0) * q;
          const { at: p, dir } = path.point(x);
          const m = inward(dir);
          return { x: p.x + m.x * deepAt(x) * q, y: p.y + m.y * deepAt(x) * q };
        };
        const [p, q] = [at(q0), at(q1)];
        if (ink.inside(p) && ink.inside(q)) move(g, [p, q]);
      }
    }
    g.stroke({ width: Math.max(1.3 / ink.res, width), color: ink.color, alpha });
  };
  strokes(1, 1.25, 0.94 + 0.06 * ink.beat(0));
  if (ink.solid > 0.01) strokes(-1, 1.25, ink.solid * (0.85 + 0.15 * ink.beat(0)));
  if (ink.solid > 0.01) {
    for (const pts of sides) move(g, pts);
    g.stroke({ width: hair + 2 * CUT.side, color: CASING, alpha: CUT.alpha * ink.solid, join: 'round' });
    for (const pts of sides) move(g, pts);
    g.stroke({ width: hair, color: ink.color, alpha: 0.95 * ink.solid, join: 'round' });
  }
  rule(g, path, parts, line, ink.color, 0.92 + 0.08 * ink.beat(0));
}

/** 3: burin strokes off a fine rule into the land, as hills are hatched; long and short in a fight. */
function rays(g: Graphics, path: Path, runs: readonly Span[], ink: Ink): void {
  const { line, depth, dash, gap } = sizes(ink);
  const pitch = mix(5.2 * ink.k, 6.4, ink.edge);
  const parts = pieces(runs, dash, gap, ink.solid);
  bed(g, path, parts, depth * 0.8, ink);
  const grow = 1 + 0.24 * ink.beat(0);
  const foot = Math.max(1.3 / ink.res, line * 1.25);
  const strokes: Point[][] = [];
  for (const [a, b] of parts) {
    const n = Math.max(1, Math.round((b - a) / pitch));
    for (let i = ink.solid < 1 ? 0 : 1; i <= n; i++) {
      const s = a + ((b - a) * i) / n;
      if (ink.cut([[s - 1, s + 1]]).length === 0) continue;
      const { at } = path.point(s);
      const [p, q] = [path.point(s - 5).at, path.point(s + 5).at];
      const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const d = { x: (q.x - p.x) / l, y: (q.y - p.y) / l };
      const m = inward(d);
      const long = mix(0.62, i % 2 === 0 ? 1.12 : 0.6, ink.solid) * depth * grow * mix(1, 0.35 + 0.65 * ink.full(s), ink.edge);
      const w = foot / 2;
      strokes.push([
        { x: at.x - d.x * w, y: at.y - d.y * w },
        { x: at.x + d.x * w, y: at.y + d.y * w },
        { x: at.x + m.x * long + d.x * 0.3, y: at.y + m.y * long + d.y * 0.3 },
        { x: at.x + m.x * long - d.x * 0.3, y: at.y + m.y * long - d.y * 0.3 },
      ]);
    }
  }
  const alpha = 0.86 + 0.14 * ink.beat(0);
  for (const s of strokes) g.poly(s);
  g.stroke({ width: 2 * CUT.side, color: CASING, alpha: 0.6, join: 'round' });
  for (const s of strokes) g.poly(s);
  g.fill({ color: ink.color, alpha });
  rule(g, path, ink.cut(parts), line, ink.color, alpha);
}

/** 4: the swelled line of an engraver's title page: single cuts, thick in the middle and running out; in a
 * fight one unbroken line that swells and thins, with a fine rule inside it. */
function swelled(g: Graphics, path: Path, runs: readonly Span[], ink: Ink): void {
  const { hair, depth, dash, gap } = sizes(ink);
  const thick = mix(mix(3.2, 3.8, ink.solid), 4.6, ink.edge) * (1 + 0.3 * ink.beat(0));
  const thin = mix(0, 2, ink.solid);
  const parts = runs.flatMap(([a, b]) => evenly(a, b, dash + gap * 0.4 * (1 - ink.solid) + gap * ink.solid, gap * 0.6 * (1 - ink.solid) + 0.51));
  bed(g, path, parts, depth * 0.55, ink);
  const mid = thick / 2;
  const shape = (grow: number): void => {
    for (const [a, b] of parts) {
      if (ink.cut([[a, b]]).length === 0) continue;
      const n = Math.max(6, Math.round((b - a) / 3));
      const [left, right]: [Point[], Point[]] = [[], []];
      const out = 0.4 * ink.solid + grow * (1 - ink.solid);
      for (let i = 0; i <= n; i++) {
        const u = i / n;
        const s = a - out + (b - a + 2 * out) * u;
        const { at, dir } = path.point(s);
        const m = inward(dir);
        const w = thick * mix(1, 0.35 + 0.65 * ink.full(s), ink.edge);
        const half = mix(thin, w, Math.sin(Math.PI * u) ** mix(0.75, 1.5, ink.solid)) / 2 + grow;
        left.push({ x: at.x + m.x * (mid + half), y: at.y + m.y * (mid + half) });
        right.unshift({ x: at.x + m.x * (mid - half), y: at.y + m.y * (mid - half) });
      }
      g.poly([...left, ...right]);
    }
  };
  shape(CUT.side);
  g.fill({ color: CASING, alpha: CUT.alpha });
  shape(0);
  g.fill({ color: ink.color, alpha: 0.92 + 0.08 * ink.beat(0) });
  if (ink.solid > 0.01) {
    const off = thick / 2 + depth * 0.62;
    const { track, spans } = within(path, off, ink.cut(runs), ink.ends);
    rule(g, track, spans, hair, ink.color, 0.92 * ink.solid);
  }
}

/** 5: the cord a seal hangs on, two strands; short lengths of it, one whole cord in a fight. */
function cord(g: Graphics, path: Path, runs: readonly Span[], ink: Ink): void {
  const { hair, line, depth } = sizes(ink);
  const w = mix(hair, line, 0.6);
  const high = (depth / 2) * mix(0.74, 0.8, ink.edge) * (1 + 0.22 * ink.beat(0));
  const wish = mix(22 * ink.k, 30, ink.edge);
  for (const [a, b] of runs) {
    // Half turns along the stretch: three of a length, one (closing) between.
    const n = Math.max(3, Math.round((b - a) / (wish / 2)));
    const half = (b - a) / n;
    const cell = 4;
    const lengths: Span[] = [];
    if (ink.solid >= 1) lengths.push([a, b]);
    else {
      const m = Math.max(1, Math.round((n + 1) / cell));
      const step = (b - a + half * (1 - ink.solid)) / m;
      for (let i = 0; i < m; i++) lengths.push([a + i * step, a + (i + 1) * step - half * (1 - ink.solid)]);
    }
    bed(g, path, lengths, high * 2, ink);
    for (const [c, d] of lengths) {
      const turns = Math.max(1, Math.round((d - c) / half));
      const long = (d - c) / turns;
      const strand = (sign: number, from: number, to: number): Point[] => {
        const out: Point[] = [];
        const steps = Math.max(2, Math.round((to - from) / 2.4));
        for (let i = 0; i <= steps; i++) {
          const s = from + ((to - from) * i) / steps;
          const { at, dir } = path.point(s);
          const m = inward(dir);
          const off = high + sign * high * mix(1, 0.4 + 0.6 * ink.full(s), ink.edge) * Math.sin((Math.PI * (s - c)) / long);
          out.push({ x: at.x + m.x * off, y: at.y + m.y * off });
        }
        return out;
      };
      const draw = (parts: readonly Point[][]): void => {
        for (const p of parts) move(g, p);
        g.stroke({ width: w + 2 * CUT.side, color: CASING, alpha: 0.95, join: 'round' });
        for (const p of parts) move(g, p);
        g.stroke({ width: w, color: ink.color, alpha: 0.9 + 0.1 * ink.beat(0), join: 'round' });
      };
      const seen = ink.cut([[c, d]]);
      draw(seen.map(([p, q]) => strand(1, p, q)));
      draw(seen.map(([p, q]) => strand(-1, p, q)));
      // Over and under in turn.
      draw(
        Array.from({ length: turns + 1 }, (_, i) => c + i * long)
          .filter((s, i) => i % 2 === 0 && s > c + 1 && s < d - 1 && ink.cut([[s - 3, s + 3]]).length > 0)
          .map((s) => strand(1, s - long * 0.24, s + long * 0.24)),
      );
      if (ink.solid > 0.01) {
        for (let i = 0; i < turns; i++) {
          const s = c + (i + 0.5) * long;
          if (ink.cut([[s - 1, s + 1]]).length === 0) continue;
          const { at, dir } = path.point(s);
          const m = inward(dir);
          const r = high * 0.42 * ink.solid * mix(1, 0.4 + 0.6 * ink.full(s), ink.edge);
          const o = { x: at.x + m.x * high, y: at.y + m.y * high };
          g.poly([
            { x: o.x - dir.x * r * 1.9, y: o.y - dir.y * r * 1.9 },
            { x: o.x + m.x * r, y: o.y + m.y * r },
            { x: o.x + dir.x * r * 1.9, y: o.y + dir.y * r * 1.9 },
            { x: o.x - m.x * r, y: o.y - m.y * r },
          ]);
        }
        g.fill({ color: ink.color, alpha: ink.solid });
      }
    }
  }
}

export const MOTIFS: Readonly<Record<MotifId, (g: Graphics, path: Path, runs: readonly Span[], ink: Ink) => void>> = { '1': neatline, '2': hatch, '3': rays, '4': swelled, '5': cord };
