/** The small signs the variants are made of, in css px, out of the client's own pieces and colours. */
import type { Graphics } from 'pixi.js';
import { chevronStrokes } from '@client/render/badgeLayout.ts';
import { BADGE_DOWN, BADGE_UP, CASING, CUT, DARK_PLATE, INK } from '@client/render/style.ts';

export { CASING, CUT, DARK_PLATE, INK };
export const OWN = 0x86a6ea;
export const FOE = 0xe5785e;
export const IVORY = 0xece4d1;

/** What one unit of a fight shows: its charge, or that it died; `now`: 0..1, it changed this round. */
export interface Unit {
  readonly state: 'charged' | 'empty' | 'killed';
  readonly up: number;
  readonly down: number;
  readonly pulse: number;
}

export function chevron(g: Graphics, dir: 'up' | 'down', x: number, y: number, size: number, count = 1): void {
  const color = dir === 'up' ? BADGE_UP : BADGE_DOWN;
  const lines = chevronStrokes(dir, size, Math.min(3, count));
  for (const [c, w] of [
    [0x0a0907, size * 0.3 + 2.6],
    [color, size * 0.3],
  ] as const) {
    for (const line of lines) {
      line.forEach((p, i) => (i === 0 ? g.moveTo(x + p.x, y + p.y) : g.lineTo(x + p.x, y + p.y)));
    }
    g.stroke({ width: w, color: c, cap: 'round', join: 'round' });
  }
}

export function lozenge(g: Graphics, x: number, y: number, half: number): Graphics {
  return g.poly([x, y - half, x + half, y, x, y + half, x - half, y]);
}

/**
 * A unit as a charge lozenge (the store row's own sign): solid for a charge, hollow with a rule for
 * a spent one, four ink dots for a lost one. The opponent's has a dark centre, as its packets have.
 */
export function unitLozenge(g: Graphics, x: number, y: number, half: number, unit: Unit, enemy: boolean): void {
  const h = half * unit.pulse;
  const color = enemy ? FOE : OWN;
  if (unit.state === 'killed') {
    for (const [dx, dy] of [[0, -h], [h, 0], [0, h], [-h, 0]] as const)
      g.circle(x + dx * 0.72, y + dy * 0.72, 1.5).fill(CASING);
    for (const [dx, dy] of [[0, -h], [h, 0], [0, h], [-h, 0]] as const)
      g.circle(x + dx * 0.72, y + dy * 0.72, 0.8).fill({ color: INK, alpha: 0.75 });
    return;
  }
  lozenge(g, x, y, h + 1.9).fill(CASING);
  if (unit.state === 'charged') {
    lozenge(g, x, y, h).fill(color);
    if (enemy) lozenge(g, x, y, h * 0.36).fill(CASING);
    return;
  }
  lozenge(g, x, y, h).fill(DARK_PLATE);
  lozenge(g, x, y, h - 0.6).stroke({ width: 1.2, color });
}

/** A straight dotted or solid ink rule on its casing. */
export function rule(g: Graphics, x0: number, y0: number, x1: number, y1: number, alpha = 1, width = 1): void {
  g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width: width + 2, color: CASING, alpha: 0.8 * alpha });
  g.moveTo(x0, y0).lineTo(x1, y1).stroke({ width, color: INK, alpha });
}

/** The glyph of an end: a flag (taken), a shield (held), two arrows (both turned back); about 11 px. */
export function verdict(g: Graphics, x: number, y: number, kind: 'captured' | 'held' | 'bounced', s = 1): void {
  const path = (): void => {
    if (kind === 'captured') {
      g.moveTo(x - 3.5 * s, y + 5.5 * s).lineTo(x - 3.5 * s, y - 5 * s).lineTo(x + 4.5 * s, y - 2.6 * s).lineTo(x - 3.5 * s, y);
    } else if (kind === 'held') {
      g.moveTo(x, y - 5.5 * s)
        .lineTo(x + 5 * s, y - 3.5 * s)
        .bezierCurveTo(x + 5 * s, y + 1.5 * s, x + 3 * s, y + 4 * s, x, y + 5.8 * s)
        .bezierCurveTo(x - 3 * s, y + 4 * s, x - 5 * s, y + 1.5 * s, x - 5 * s, y - 3.5 * s)
        .closePath();
    } else {
      g.moveTo(x + 5 * s, y - 3 * s).lineTo(x - 4 * s, y - 3 * s).moveTo(x - 5 * s, y + 3 * s).lineTo(x + 4 * s, y + 3 * s);
    }
  };
  path();
  g.stroke({ width: 4, color: CASING, cap: 'round', join: 'round' });
  path();
  g.stroke({ width: 1.6, color: IVORY, cap: 'round', join: 'round' });
}

/** Points along an arc, for hatches and outlines. */
export function onArc(r: number, a: number): { x: number; y: number } {
  return { x: r * Math.cos(a), y: r * Math.sin(a) };
}

/** A cell of a ring between two radii and two angles, as a polygon. */
export function cell(r0: number, r1: number, a0: number, a1: number): number[] {
  const out: number[] = [];
  const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / 0.09));
  for (let i = 0; i <= n; i++) {
    const p = onArc(r1, a0 + ((a1 - a0) * i) / n);
    out.push(p.x, p.y);
  }
  for (let i = n; i >= 0; i--) {
    const p = onArc(r0, a0 + ((a1 - a0) * i) / n);
    out.push(p.x, p.y);
  }
  return out;
}
