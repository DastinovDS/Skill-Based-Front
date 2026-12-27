/** The helmet of the stack: the client's own outline, drawn as far as its unit is made. */
import type { Graphics } from 'pixi.js';
import { hatchAcross } from '@client/render/pieceShapes.ts';
import { CASING, DARK_PLATE, INK } from '@client/render/style.ts';
import { dashLoop, helmet, type Point } from '@client/units/helmet.ts';
import { HATCHES, look as fightLook } from '../fight-line-up/look.ts';

/** The own helmet, 100 units wide, round its middle. */
const H = helmet('own', 100);
export const DOME = H.dome;
export const BAND = H.band ?? [];
export const STRAP = H.strap;
/** Half the helmet's drawing against its width, without the casing. */
export const HALF = { x: 0.48, y: 0.43 } as const;

export type Line = readonly Point[];

const lengthOf = (l: Line): number => l.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - (l[i] as Point).x, p.y - (l[i] as Point).y), 0);
/** The part of a line between two shares of its length. */
export function slice(l: Line, from: number, to: number): Point[] {
  const total = lengthOf(l);
  const [a, b] = [from * total, to * total];
  const out: Point[] = [];
  let walked = 0;
  for (let i = 1; i < l.length; i++) {
    const [p, q] = [l[i - 1] as Point, l[i] as Point];
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    const at = (s: number): Point => ({ x: p.x + ((q.x - p.x) * s) / (d || 1), y: p.y + ((q.y - p.y) * s) / (d || 1) });
    if (walked + d > a && walked < b) {
      if (out.length === 0) out.push(at(Math.max(0, a - walked)));
      out.push(at(Math.min(d, b - walked)));
    }
    walked += d;
  }
  return out;
}

// The dome runs from the back of the brim over the crown to the visor and back under it.
const crown = DOME.reduce((best, p, i) => (p.y < (DOME[best] as Point).y ? i : best), 0);
const visor = DOME.reduce((best, p, i) => (p.x > (DOME[best] as Point).x ? i : best), 0);
export const LOOP: Line = [...DOME, DOME[0] as Point];
const middle = Math.floor(BAND.length / 2);
/** One continuous way round, then the brim and the strap. */
const ROUND: readonly { line: Line; share: number }[] = [
  { line: LOOP, share: 0.84 },
  { line: BAND, share: 0.12 },
  { line: STRAP, share: 0.04 },
];
/** From the middle of the brim both ways up to the crown. */
const BOTH: readonly Line[] = [
  [...BAND.slice(0, middle + 1).reverse(), ...DOME.slice(0, crown + 1)],
  [...BAND.slice(middle), ...DOME.slice(crown, visor + 1).reverse()],
];
const UNDER: Line = [...DOME.slice(visor), DOME[0] as Point];

export interface Drawn {
  readonly lines: Point[][];
  /** Where the line is being drawn now. */
  readonly heads: Point[];
}

/** The outline as far as `p`. */
export function outline(way: 'loop' | 'both' | 'strokes', p: number): Drawn {
  if (p >= 1) return { lines: [[...LOOP], [...BAND], [...STRAP]], heads: [] };
  if (p <= 0) return { lines: [], heads: [] };
  if (way === 'both') {
    const lines = BOTH.map((l) => slice(l, 0, p));
    return { lines, heads: lines.flatMap((l) => l.slice(-1)) };
  }
  const lines: Point[][] = [];
  let left = p;
  for (const { line, share } of ROUND) {
    if (left <= 0) break;
    lines.push(slice(line, 0, Math.min(1, left / share)));
    left -= share;
  }
  return { lines, heads: (lines.at(-1) ?? []).slice(-1) };
}

/** The six strokes: five of the dome, the sixth the brim and the strap. */
export const STROKES: readonly (readonly Line[])[] = [
  ...[0, 1, 2, 3, 4].map((i) => [slice(LOOP, i / 5 + 0.012, (i + 1) / 5 - 0.012)]),
  [BAND, STRAP],
];
export const WHOLE: readonly Line[] = [LOOP, BAND, STRAP];
export { UNDER };

export const mixColor = (a: number, b: number, q: number): number => {
  const part = (s: number): number => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * q) << s;
  return part(16) | part(8) | part(0);
};

const inDome = (x: number, y: number): boolean =>
  DOME.reduce((inside, p, i) => {
    const q = DOME[(i + 1) % DOME.length] as Point;
    return p.y > y !== q.y > y && x < p.x + ((q.x - p.x) * (y - p.y)) / (q.y - p.y) ? !inside : inside;
  }, false);

/** Draws helmets `w` css px wide, turned to nothing: `put` gives where they stand. */
export class Pen {
  constructor(
    readonly g: Graphics,
    /** Device pixels per css px: no line gets thinner than one of them. */
    readonly res: number,
  ) {}

  hair(w: number): number {
    return Math.max(w, 1 / this.res);
  }

  path(l: Line, x: number, y: number, w: number): Graphics {
    const k = w / 100;
    l.forEach((p, i) => (i === 0 ? this.g.moveTo(x + p.x * k, y + p.y * k) : this.g.lineTo(x + p.x * k, y + p.y * k)));
    return this.g;
  }

  poly(l: Line, x: number, y: number, w: number): Graphics {
    const k = w / 100;
    return this.g.poly(l.flatMap((p) => [x + p.x * k, y + p.y * k]));
  }

  /** The dark ground: the casing round the whole outline and the inside of the dome. */
  ground(x: number, y: number, w: number, casing: number, alpha = 1, inside: number = DARK_PLATE): void {
    for (const l of [BAND, STRAP]) this.path(l, x, y, w).stroke({ width: casing, color: CASING, alpha, cap: 'round', join: 'round' });
    this.poly(DOME, x, y, w).stroke({ width: casing, color: CASING, alpha, join: 'round' });
    this.poly(DOME, x, y, w).fill({ color: inside, alpha });
  }

  /** The inside of a spent unit, as the line-up and the garrison show it (section 86). */
  spent(x: number, y: number, w: number, color: number, alpha: number): void {
    const h = HATCHES[fightLook.piece];
    if (h === undefined || alpha <= 0) return;
    const k = w / 100;
    this.poly(DOME, x, y, w).fill({ color: mixColor(DARK_PLATE, color, h.ground), alpha });
    // The pitch of the line-up's helmet (20 units wide), a little wider on a larger one.
    const unit = (Math.max(1, w / 21) ** 0.5 * 21) / 20;
    for (const [a, b] of hatchAcross(DOME, 0, (h.pitch * unit) / k)) this.g.moveTo(x + a.x * k, y + a.y * k).lineTo(x + b.x * k, y + b.y * k);
    this.g.stroke({ width: this.hair(h.width * unit), color: mixColor(DARK_PLATE, color, h.rule), alpha });
  }

  lines(lines: readonly Line[], x: number, y: number, w: number, width: number, color: number, alpha = 1): void {
    for (const l of lines) if (l.length > 1) this.path(l, x, y, w);
    this.g.stroke({ width: this.hair(width), color, alpha, cap: 'round', join: 'round' });
  }

  /** The plan of the outline: dots a constant way apart; those under the helmet `over` in front are left out. */
  dots(x: number, y: number, w: number, step: number, r: number, color: number, alpha: number, over?: { x: number; y: number; w: number }): void {
    const k = w / 100;
    for (const d of dashLoop(DOME, 0.01, step / k)) {
      const p = d[0];
      if (p === undefined) continue;
      const [px, py] = [x + p.x * k, y + p.y * k];
      if (over !== undefined && inDome(((px - over.x) * 100) / over.w, ((py - over.y) * 100) / over.w)) continue;
      this.g.circle(px, py, r);
    }
    this.g.fill({ color, alpha });
  }

  /** The point where the line is drawn: an ivory lozenge in a soft light. */
  head(p: Point, x: number, y: number, w: number, r: number, alpha = 1): void {
    const k = w / 100;
    const [cx, cy] = [x + p.x * k, y + p.y * k];
    for (const [f, a] of [[3.2, 0.1], [2.3, 0.16], [1.6, 0.24]] as const) this.g.circle(cx, cy, r * f).fill({ color: INK, alpha: a * alpha });
    this.g.poly([cx, cy - r, cx + r, cy, cx, cy + r, cx - r, cy]).fill({ color: 0xfffaf0, alpha });
  }
}
