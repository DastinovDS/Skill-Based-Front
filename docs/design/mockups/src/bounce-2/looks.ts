/** The signs, each a function of the age of the turn. */
import { DARK_PLATE, INK, CASING } from '@client/render/style.ts';
import { easeSettle, easeTravel } from '@client/theme/tokens.ts';
import { arc, arrow, Brush, cut, type Frame, type P } from './brush.ts';

export type SignId = string;
export interface Look {
  readonly name: string;
  /** Ticks after the turn it goes; `null`: it stays until the group is home. */
  readonly until: number | null;
  /** How far the sign reaches towards home from the middle of the helmet, in helmets: there it goes before the city. */
  readonly reach: number;
  /** The helmet itself tips back by this, radians. */
  readonly tip?: number;
  draw(b: Brush, f: Frame, place: Brush): void;
}
const { PI } = Math;
const ring = (f: Frame, gap = 5): number => f.w * 0.56 + gap * f.k;


/** How far towards home a head reaches: `want`, or less when the city is near. */
const ahead = (f: Frame, r: number, want: number): number => Math.max(r * 0.6, Math.min(r * want, f.room - 3 * f.k));

/** Where it struck, on the side of the city: three cuts in ink. */
function cuts(b: Brush, f: Frame, x: number, y: number, q: number, spread = 7): void {
  if (q <= 0) return;
  for (const s of [-1, 0, 1]) {
    const p = { x: x - (1 + Math.abs(s) * 0.4) * f.k, y: y + s * spread * 0.55 * f.k };
    const e = { x: x - (1 + 5.6 * q) * f.k, y: y + s * spread * f.k };
    b.line([p, e], 3.8, CASING);
    b.line([p, e], 1.6, INK);
  }
}

export const LOOKS: Record<string, Look | undefined> = {
  wall: {
    name: '1 Rebuff',
    until: null,
    reach: 0.55,
    draw(b, f) {
      const { k } = f;
      const r = ring(f, 5);
      const x = -r - 7 * k;
      const shut = easeSettle(f.q(0, 1.8));
      const q = easeTravel(f.q(1.6, 5));
      const h = 13.5 * k * shut;
      if (q > 0.03) {
        const path = [{ x: x + 1.5 * k, y: r * 0.12 }, ...arc(r, PI * 0.86, PI / 2), { x: ahead(f, r, 0.95), y: r * 0.98 }];
        b.shape(arrow(cut(path, 0, q), 1.7 * k, 2.7 * k, { length: 11.5 * k, half: 7 * k }), { fill: f.color, edge: 1 });
      }
      if (h > 1)
        b.shape([{ x: x - 2.4 * k, y: h - 1.6 * k }, { x: x + 2.4 * k, y: h }, { x: x + 2.4 * k, y: -h }, { x: x - 2.4 * k, y: -h + 1.6 * k }], { fill: f.foe, edge: 1.1 });
    },
  },
  hairpin: {
    name: '2 There and back',
    until: null,
    reach: 0.55,
    draw(b, f) {
      const { k } = f;
      const r = ring(f, 4);
      const there = [{ x: ahead(f, r, 1.5), y: -r }, ...arc(r, -PI / 2, -PI)];
      const back = [...arc(r, -PI, -PI * 1.5), { x: ahead(f, r, 1.7), y: r }];
      const p = easeSettle(f.q(0, 3));
      const q = easeTravel(f.q(2.6, 5));
      const way = cut(there, 0, Math.max(0.02, p));
      b.line(way, 6.6, CASING);
      b.line(way, 4.4, INK);
      b.line(way, 2.4, DARK_PLATE);
      cuts(b, f, -r - 1.6 * k, 0, f.q(2.6, 1.5));
      if (q > 0.03) b.shape(arrow(cut(back, 0, q), 2.4 * k, 2.4 * k, { length: 12 * k, half: 7 * k }), { fill: f.color, edge: 1 });
    },
  },
  swing: {
    name: '3 Swing',
    until: null,
    reach: 0.85,
    draw(b, f) {
      const { k } = f;
      const r = ring(f, 7);
      const q = easeTravel(f.q(1.5, 5));
      const a = PI - PI * q;
      const push = r - 5 * k;
      const tip: P[] = [-1, 0, 1].map((s) => {
        const [d, w] = s === 0 ? [push + 14 * k, 0] : [push, s * 8 * k];
        return { x: Math.cos(a) * d - Math.sin(a) * w, y: Math.sin(a) * d + Math.cos(a) * w };
      });
      if (q > 0.03)
        for (const [i, d] of [-1, 3, 7].entries()) {
          const way = arc(push + (4 + d) * k, PI - 0.22 - 0.03 * i, Math.min(PI - 0.3, a + 0.42));
          b.line(way, 3.4, CASING);
          b.line(way, 1.5, i === 1 ? f.color : INK);
        }
      cuts(b, f, -push - 14 * k, 0, f.q(0.6, 1.5));
      b.shape(tip, { fill: f.color, edge: 1.5 });
    },
  },
  hook: {
    name: '4 Sweep',
    until: 50,
    reach: 0.55,
    draw(b, f) {
      const { k } = f;
      const r = ring(f, 5);
      const path = [...arc(r, -PI * 0.2, -PI * 1.5), { x: r * 0.55, y: r }];
      const q = easeTravel(f.q(0, 6));
      if (q <= 0.03) return;
      cuts(b, f, -r - 4 * k, 0, f.q(2.8, 1.5));
      b.shape(arrow(cut(path, 0, q), 0.3 * k, 3.4 * k, { length: 12 * k, half: 7.6 * k }, 0.9), { fill: f.color, edge: 1 });
    },
  },
  flung: {
    name: '5 Flung',
    until: 50,
    reach: 0.55,
    draw(b, f, place) {
      const { k } = f;
      const r = ring(f, 5);
      const d = Math.hypot(f.x - f.city.x, f.y - f.city.y) - f.city.r;
      const tail = -Math.min(Math.max(r * 1.1, d - 4 * k), r * 3);
      const end = ahead(f, r, 1.55);
      const path = Array.from({ length: 25 }, (_, i) => {
        const u = i / 24;
        const x = tail + (end - tail) * u;
        const top = -tail / (end - tail);
        const s = u < top ? u / top : 1 - ((u - top) / (1 - top)) * 0.75;
        return { x, y: (r + k) * Math.sin((s * PI) / 2) };
      });
      const q = easeSettle(f.q(0, 5));
      cuts(place, f, f.city.r + 9 * k, 0, f.q(0, 1.5));
      if (q > 0.05) b.shape(arrow(cut(path, 0, q), 0.4 * k, 3 * k, { length: 12 * k, half: 7 * k }), { fill: f.color, edge: 1 });
    },
  },
  jaws: {
    name: '6 Shut',
    until: null,
    reach: 0.95,
    draw(b, f) {
      const { k } = f;
      const r = ring(f, 5);
      const shut = easeSettle(f.q(0, 2.4));
      const q = easeSettle(f.q(2, 3.5));
      if (q > 0.05) {
        const path = [{ x: 0, y: 0 }, { x: r + 15 * k * q, y: 0 }];
        b.shape(arrow(path, 3 * k, 3 * k, { length: 11 * k, half: 8 * k }), { fill: f.color, edge: 1.1 });
      }
      for (const s of [1, -1]) {
        const leaf = arc(r + k, PI * 0.42, PI * 0.42 + (PI * 0.58) * shut).map((p) => ({ x: p.x, y: p.y * s }));
        if (shut > 0.05) b.shape(arrow(leaf, k, 2.8 * k, null), { fill: f.foe, edge: 1 });
      }
    },
  },
  reel: {
    name: '7 Reeling',
    until: null,
    reach: 0.5,
    tip: 0.36,
    draw(b, f) {
      const { k } = f;
      cuts(b, f, -f.w * 0.62, 2 * k, f.q(0, 1.5), 8);
    },
  },
};
