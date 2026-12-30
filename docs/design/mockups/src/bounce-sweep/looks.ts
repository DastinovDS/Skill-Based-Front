/** Sweep in four finishes, each a function of the age of the turn, drawn with the lines the map already has. */
import { barbHead } from '@client/render/casedArrow.ts';
import { shade } from '@client/render/helmetInk.ts';
import { CASED, CASING, FINE_RING, INK, REWIND, RIBBON_ENGRAVED } from '@client/render/style.ts';
import { easeSettle, easeTravel } from '@client/theme/tokens.ts';
import { arc, arrow, cut, pathLength, pointAlong, type Brush, type Frame, type P } from '../bounce-2/brush.ts';
import { LOOKS as ROUND_TWO } from '../bounce-2/looks.ts';

/** `line`: the thinnest line of the map, in units of `Frame.k`. */
export type Place = Frame & { readonly hair: number };
export interface Look {
  readonly name: string;
  /** Points all along the finished sign and how far its ink reaches from them, px: what it must keep off. */
  trace(f: Place): { readonly points: readonly P[]; readonly half: number };
  draw(b: Brush, f: Place): void;
}
const { PI } = Math;
/** The way round the helmet, 600 ms, and the blow as it passes the city's side. */
const GROW = 6;
const WIDE = RIBBON_ENGRAVED.attack.width;
const DARK = WIDE + FINE_RING.casing;

interface Way {
  /** Clear of the brim of the helmet, px at `k` 1. */
  readonly gap: number;
  /** Where the way there begins, turns from home (below the helmet), and how far past its middle the head stands. */
  readonly from: number;
  readonly tip: number;
}
const radius = (f: Pick<Place, 'w' | 'k'>, way: Way): number => f.w * 0.5 + way.gap * f.k;
function around(f: Place, way: Way): P[] {
  const r = radius(f, way);
  return [...arc(r, -PI * way.from, -PI * 1.5), { x: way.tip * r, y: r }];
}
const traceOf =
  (way: Way, half: number, blow: number) =>
  (f: Place): ReturnType<Look['trace']> => ({
    points: [...around(f, way), { x: -radius(f, way) - (blow - half) * f.k, y: 0 }],
    half: half * f.k,
  });

/** The barbed head of an undo, `size` of it, its tip at the end of `path`. */
function head(b: Brush, path: readonly P[], k: number, size: number, ink: { fill: number; edge?: number; width?: number }): void {
  const end = pointAlong(path, pathLength(path));
  const { length, width, casing } = REWIND.ringHead;
  const pts = barbHead(end.at, end.dir, length * size * k, width);
  const flat = b.flat(pts);
  b.g.poly(flat).stroke({ width: (casing + (ink.edge === undefined ? 0 : (ink.width ?? 1))) * k, color: CASING, alpha: b.alpha, join: 'round' });
  b.g.poly(flat).fill({ color: ink.fill, alpha: b.alpha });
  if (ink.edge !== undefined) b.g.poly(flat).stroke({ width: (ink.width ?? 1) * k, color: ink.edge, alpha: b.alpha, join: 'round' });
}
/** The body stops inside the head. */
const body = (path: readonly P[], k: number, size: number): P[] => {
  const l = pathLength(path);
  const at = Math.max(0.02, 1 - (REWIND.ringHead.length * size * 0.6 * k) / l);
  return cut(path, 0, at);
};

/** Ticks of a shot that strikes (`inkBurst`), three of them, on the side of the city. */
function blow(b: Brush, f: Place, r: number, q: number): void {
  if (q <= 0) return;
  const { k } = f;
  for (const pass of [0, 1])
    for (const s of [-1, 0, 1]) {
      const a = PI + s * 0.3;
      const from = r + 3.6 * k;
      const to = from + 3.8 * k * q;
      const ray = [from, to].map((d) => ({ x: Math.cos(a) * d, y: Math.sin(a) * d }));
      if (pass === 0) b.line(ray, 3.4, CASING, 0.8, 'round');
      else b.line(ray, Math.max(1.4, f.hair), INK, 1, 'round');
    }
}

const BURIN: Way = { gap: 4, from: 0.3, tip: 0.5 };
const LINE: Way = { gap: 3, from: 0.52, tip: 0.4 };
const WALKED: Way = { gap: 3.4, from: 0.25, tip: 0.45 };
const SPENT: Way = { gap: 4, from: 0.35, tip: 0.5 };

export const LOOKS: Record<string, Look | undefined> = {
  burin: {
    name: '1 Burin',
    trace: traceOf(BURIN, 3, 8),
    draw(b, f) {
      const { k } = f;
      const q = easeTravel(f.q(0, GROW));
      if (q <= 0.12) return;
      const path = cut(around(f, BURIN), 0, q);
      const stroke = b.flat(arrow(body(path, k, 1.15), 0.35 * k, 2.1 * k, null, 1));
      b.g.poly(stroke).stroke({ width: FINE_RING.casing * k, color: CASING, alpha: b.alpha, join: 'round' });
      blow(b, f, radius(f, BURIN), easeSettle(f.q(3, 1.5)));
      head(b, path, k, 1.15, { fill: f.color });
      b.g.poly(stroke).fill({ color: f.color, alpha: b.alpha });
    },
  },
  line: {
    name: '2 Line',
    trace: traceOf(LINE, 3, 8),
    draw(b, f) {
      const { k } = f;
      const q = easeTravel(f.q(0, GROW));
      if (q <= 0.12) return;
      const path = cut(around(f, LINE), 0, q);
      const line = body(path, k, 1);
      b.line(line, DARK, CASING, 1, 'round');
      blow(b, f, radius(f, LINE), easeSettle(f.q(3, 1.5)));
      head(b, path, k, 1, { fill: f.color });
      b.line(line, Math.max(WIDE, f.hair), f.color, 1, 'round');
    },
  },
  walked: {
    name: '3 Walked',
    trace: traceOf(WALKED, 3, 5),
    draw(b, f) {
      const { k } = f;
      const r = radius(f, WALKED);
      const { step } = CASED.walked;
      const there = arc(r, -PI * WALKED.from, -PI);
      const back = [...arc(r, -PI, -PI * 1.5), { x: WALKED.tip * r, y: r }];
      const p = easeTravel(f.q(0, GROW * 0.5));
      const q = easeTravel(f.q(GROW * 0.4, GROW * 0.6));
      const l = pathLength(there);
      const dots: P[] = [];
      for (let d = l - 5 * k; d > 0; d -= step * k) if (l - d < l * 1.02 && d <= l * p) dots.push(b.at(pointAlong(there, d).at));
      const dot = Math.max(1, f.hair * 0.7) * k;
      for (const d of dots) b.g.circle(d.x, d.y, dot + 1.2 * k);
      if (dots.length > 0) b.g.fill({ color: CASING, alpha: b.alpha * 0.9 });
      for (const d of dots) b.g.circle(d.x, d.y, dot);
      if (dots.length > 0) b.g.fill({ color: INK, alpha: b.alpha });
      const hit = easeSettle(f.q(GROW * 0.4, 1.5));
      const bar = [-1, 1].map((s) => ({ x: -r + s * 4.2 * k * hit, y: 0 }));
      if (q > 0.05) {
        const path = cut(back, 0, q);
        const line = body(path, k, 1);
        b.line(line, DARK, CASING, 1, 'butt');
        head(b, path, k, 1, { fill: f.color });
        b.line(line, Math.max(WIDE, f.hair), f.color, 1, 'butt');
      }
      if (hit > 0) {
        b.line(bar, 4.2, CASING, 1, 'butt');
        b.line(bar, Math.max(1.6, f.hair), INK, 1, 'butt');
      }
    },
  },
  spent: {
    name: '4 Spent',
    trace: traceOf(SPENT, 3.5, 8),
    draw(b, f) {
      const { k } = f;
      const q = easeTravel(f.q(0, GROW));
      if (q <= 0.12) return;
      const path = cut(around(f, SPENT), 0, q);
      const dark = shade(f.color, 0.2);
      const line = body(path, k, 1.25);
      b.line(line, 6.4, CASING, 1, 'butt');
      blow(b, f, radius(f, SPENT), easeSettle(f.q(3, 1.5)));
      const edge = Math.max(1.2, f.hair);
      b.line(line, 1.6 + 2 * edge, f.color, 1, 'butt');
      head(b, path, k, 1.25, { fill: dark, edge: f.color, width: edge });
      b.line(cut(line, 0.02, 1), 1.6, dark, 1, 'butt');
    },
  },
  old: {
    name: 'Sweep of round 2',
    trace: traceOf({ gap: 7, from: 0.2, tip: 0.55 }, 7.6, 10),
    draw(b, f) {
      ROUND_TWO['hook']?.draw(b, f, b);
    },
  },
};
