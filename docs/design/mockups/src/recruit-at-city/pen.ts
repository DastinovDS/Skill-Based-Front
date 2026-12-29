/** The helmets of the stack, from the client's own outline and with its line widths. */
import type { Graphics } from 'pixi.js';
import { hatchAcross } from '@client/render/pieceShapes.ts';
import { CASING, DARK_PLATE } from '@client/render/style.ts';
import { dashLoop, helmet, helmetLines, type Point } from '@client/units/helmet.ts';
import { HATCHES, look as fightLook } from '../fight-line-up/look.ts';
import { lookNow } from './looks.ts';

/** The own helmet, 100 units wide, round its middle. */
const H = helmet('own', 100);
export const DOME = H.dome;
export const BAND = H.band ?? [];
export const STRAP = H.strap;
/** Half the helmet's drawing against its width, without the casing. */
export const HALF = { x: 0.48, y: 0.43 } as const;

export type Line = readonly Point[];
/** The dome with its last point joined to the first one. */
export const RIM: Line = [...DOME, DOME[0] as Point];

/** The dark inside of a helmet that is not begun, and its dotted outline, css px. */
const BLANK = { inside: 0x14120f, casing: 0.8, line: 1.1 } as const;

const lengthOf = (l: Line): number => l.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - (l[i] as Point).x, p.y - (l[i] as Point).y), 0);
const ROUND = lengthOf(RIM);

export const mixColor = (a: number, b: number, q: number): number => {
  const part = (s: number): number => Math.round(((a >> s) & 255) + (((b >> s) & 255) - ((a >> s) & 255)) * q) << s;
  return part(16) | part(8) | part(0);
};

/** Draws helmets `w` css px wide round (`x`, `y`). */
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

  line(l: Line, x: number, y: number, w: number, width: number, color: number, alpha = 1): void {
    if (alpha <= 0) return;
    this.path(l, x, y, w).stroke({ width: this.hair(width), color, alpha, cap: 'round', join: 'round' });
  }

  /** The dark ground under a whole helmet: the casing round its lines and the inside of the dome. */
  ground(x: number, y: number, w: number, alpha = 1, inside: number = DARK_PLATE, casing = alpha): void {
    const { casing: wide } = helmetLines(w);
    for (const l of [BAND, STRAP, RIM]) this.line(l, x, y, w, wide, CASING, casing);
    this.poly(DOME, x, y, w).fill({ color: inside, alpha });
  }

  /**
   * The inside of a unit without a charge, as the line-up and the garrison show it (section 86); `lift`:
   * so much lighter, for a small helmet without colour.
   */
  spent(x: number, y: number, w: number, color: number, alpha: number, lift = 0): void {
    const h = HATCHES[fightLook.piece];
    if (h === undefined || alpha <= 0) return;
    const k = w / 100;
    this.poly(DOME, x, y, w).fill({ color: mixColor(DARK_PLATE, color, h.ground + lift), alpha });
    // The pitch of the line-up's helmet (20 units wide), a little wider on a larger one.
    const unit = (Math.max(1, w / 21) ** 0.5 * 21) / 20;
    for (const [a, b] of hatchAcross(DOME, 0, (h.pitch * unit) / k)) this.g.moveTo(x + a.x * k, y + a.y * k).lineTo(x + b.x * k, y + b.y * k);
    this.g.stroke({ width: this.hair(h.width * unit), color: mixColor(DARK_PLATE, color, h.rule + lift), alpha });
  }

  /** The rim, the brim and the strap of a whole helmet. */
  whole(x: number, y: number, w: number, color: number, alpha = 1): void {
    const lines = helmetLines(w);
    this.line(RIM, x, y, w, lines.edge, color, alpha);
    this.line(BAND, x, y, w, lines.band, color, alpha);
    this.line(STRAP, x, y, w, lines.strap, color, alpha);
  }

  /** A helmet that is not begun: a dark inside, a dotted outline (`dots`: how strong), no stripes. */
  blank(x: number, y: number, w: number, color: number, alpha: number, dots: number): void {
    this.ground(x, y, w, alpha, BLANK.inside, alpha * BLANK.casing);
    const k = w / 100;
    // The dots close evenly round the dome.
    const { dash: dot, space } = lookNow();
    const n = Math.round((ROUND * k) / (dot + space));
    const step = ROUND / n;
    const dash = (step * dot) / (dot + space);
    for (const d of dashLoop(DOME, dash, step - dash).slice(0, n)) this.path(d, x, y, w);
    this.g.stroke({ width: this.hair(BLANK.line), color, alpha: alpha * dots, cap: 'butt', join: 'round' });
  }
}
