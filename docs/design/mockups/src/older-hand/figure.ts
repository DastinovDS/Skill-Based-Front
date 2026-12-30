/** The new hand of an enemy on a road: its pointer, the plate under it and the sign of coming out of the fog. */
import type { Graphics, Text } from 'pixi.js';
import type { EnemyGroup } from '@client/protocol.gen.ts';
import type { Point } from '@client/render/camera.ts';
import type { Token } from '@client/render/shapes.ts';
import { CASING, DARK_PLATE, INK } from '@client/render/style.ts';
import { hand } from './hand.ts';
import { TEXT } from './marks.ts';

const clamp = (v: number): number => Math.min(1, Math.max(0, v));

// --- The pointer ---------------------------------------------------------------------------------------

/** The sizes of the pointer on the screen, css px, where a unit of the figure is `px` css px. */
export function sizes(px: number): { gap: number; length: number; half: number; notch: number; fade: number; wakeLength: number } {
  const length = Math.min(22, Math.max(9.5, 12 * px));
  return { gap: 2.2, length, half: length * 0.54, notch: length * 0.3, fade: 5, wakeLength: length * 1.15 };
}

/** How far the helmet reaches from its middle in the direction `dir`, units of the figure. */
export function reach(token: Token, dir: Point): number {
  const k = token.view.scale.x;
  const x = (token.width / 2) * k;
  const y = (dir.y < 0 ? -token.top : token.bottom) * k;
  const n = 2.6;
  return (Math.abs(dir.x / x) ** n + Math.abs(dir.y / y) ** n) ** (-1 / n);
}

/** The barbed head of the game's own arrows, along +x, its notch `gap` off the brim. */
export function drawBarb(g: Graphics, brim: number, px: number, color: number): void {
  const { gap, length, half, notch } = sizes(px);
  const at = brim + gap / px;
  const points = [at + length / px, 0, at, half / px, at + notch / px, 0, at, -half / px];
  g.clear()
    .poly(points).stroke({ width: 4.2 / px, color: CASING, join: 'miter' })
    .poly(points).fill(color)
    .stroke({ width: 1 / px, color: INK, join: 'miter' });
}

/** Three rules behind the helmet, the middle one longer: the side it comes from. */
export function drawWake(g: Graphics, brim: number, px: number, color: number): void {
  const { gap, wakeLength, half } = sizes(px);
  const at = -(brim + (gap + 0.6) / px);
  const lines = [[-half * 0.95, 0.62], [0, 1], [half * 0.95, 0.62]] as const;
  g.clear();
  for (const [width, tone] of [[3.6, CASING], [1.4, color]] as const) {
    for (const [y, share] of lines) g.moveTo(at, y / px).lineTo(at - (wakeLength * share) / px, y / px);
    g.stroke({ width: width / px, color: tone, cap: 'butt' });
  }
}

// --- The plate -------------------------------------------------------------------------------------------

export const PLATE = {
  /** `FIGURE.plate.fontSize` (11) times this stands as high as the system font. */
  style: { fontFamily: TEXT, fontSize: 13, fontWeight: '700' as const, fill: INK },
  height: 15,
  pad: 4.5,
  lozenge: 3.7,
};

/**
 * The number of units and a range stand in the helmet all the way, as own groups have them, and the plate has the
 * charges alone. A: only where the helmet cannot say it, a group charged in part (a solid helmet: all, a hatched
 * one: none); B: always.
 */
export function plateWords({ detail, units, charged }: EnemyGroup): string | null {
  if (detail !== 'exact' || units === null || charged === null) return null;
  return hand.plate === 'B' || (charged > 0 && charged < units) ? String(charged) : null;
}

export function plateBack(g: Graphics, text: Text, color: number): number {
  const { height, pad, lozenge: r } = PLATE;
  const w = text.width + 2 * pad + 2 * r + 2.5;
  g.clear().roundRect(-w / 2, -height / 2, w, height, 3).fill({ color: DARK_PLATE, alpha: 0.92 });
  text.anchor.set(0, 0.5);
  text.position.set(-w / 2 + pad, 0);
  const x = w / 2 - pad - r;
  const lozenge = [x, -r, x + r, 0, x, r, x - r, 0];
  if (text.text !== '0') g.poly(lozenge).fill(color);
  g.poly(lozenge).stroke({ width: 0.9, color: INK, join: 'miter' });
  return w;
}

// --- Out of the fog ---------------------------------------------------------------------------------------

export const ENTRY = { ring: 0.7, hold: 2, half: 11, open: 0.32, angle: 52 };

/** `at`: the border point; `inward`: into the half you see; `age`: seconds since it came. */
export function drawEntry(g: Graphics, at: Point, inward: Point, age: number, reduced: boolean, color: number, zoom: number): void {
  if (age < 0 || age >= ENTRY.hold) return;
  // As the ring of a city: a stroke keeps its width on the screen from far out.
  const k = zoom < 0.8 ? 0.8 / zoom : zoom > 2 ? 2 / zoom : 1;
  const alpha = clamp(ENTRY.hold - age);
  const across = { x: -inward.y, y: inward.x };
  const spread = age / ENTRY.ring;
  if (!reduced && spread < 1) {
    const r = 6 + 18 * (1 - (1 - spread) ** 3);
    g.circle(at.x, at.y, r * k).stroke({ width: 3 * k, color: CASING, alpha: (1 - spread) * 0.9 });
    g.circle(at.x, at.y, r * k).stroke({ width: 1.2 * k, color, alpha: 1 - spread });
  }
  const P = (along: number, side: number): Point => ({ x: at.x + (inward.x * along + across.x * side) * k, y: at.y + (inward.y * along + across.y * side) * k });
  const lines = (parts: readonly (readonly Point[])[]): void => {
    for (const [width, tone] of [[3.8, CASING], [1.5, color]] as const) {
      for (const part of parts) part.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      g.stroke({ width: width * k, color: tone, alpha, cap: 'butt', join: 'miter' });
    }
  };
  const h = ENTRY.half;
  if (hand.entry === 'A') {
    // A cut across the road and the game's barbed head behind it, on the side of the fog, pointing at the half you see.
    lines([[P(0, -h), P(0, h)]]);
    const head = [P(-3.4, 0), P(-11.4, 4.2), P(-9, 0), P(-11.4, -4.2)];
    // Hollow: a trace of what happened, not the pointer of a group.
    g.poly(head).stroke({ width: 3.2 * k, color: CASING, alpha, join: 'miter' });
    g.poly(head).fill({ color: DARK_PLATE, alpha }).stroke({ width: k, color, alpha: alpha * 0.8, join: 'miter' });
    return;
  }
  // A gate: two leaves lie across the road and swing into the half you see.
  const share = reduced ? 1 : 1 - (1 - clamp(age / ENTRY.open)) ** 3;
  const a = (ENTRY.angle * share * Math.PI) / 180;
  const leaf = h - 1.2;
  lines([-1, 1].map((side) => [P(0, side * h), P(leaf * Math.sin(a), side * (h - leaf * Math.cos(a)))]));
  for (const side of [-1, 1]) {
    const c = P(0, side * h);
    const r = 2.3 * k;
    const gem = [c.x, c.y - r, c.x + r, c.y, c.x, c.y + r, c.x - r, c.y];
    g.poly(gem).stroke({ width: 2 * k, color: CASING, alpha, join: 'miter' });
    g.poly(gem).fill({ color: INK, alpha });
  }
}
