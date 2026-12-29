/**
 * The baked looks of a fallen unit. All keep the outline and the size of the familiar helmet
 * (ui-style 23); what changes is what is left of its light: no ivory edge, no dark casing, no hatch.
 */
import type { Container } from 'pixi.js';
import { Graphics } from 'pixi.js';
import type { BakeSpec } from '@client/render/bake.ts';
import { CHIP_HELMET_WIDTH } from '@client/render/bakedShapes.ts';
import { hatchAcross } from '@client/render/pieceShapes.ts';
import { CASING, DARK_PLATE, INK } from '@client/render/style.ts';
import { helmet, helmetLines, type Helmet, type Point } from '@client/units/helmet.ts';

const flat = (points: readonly Point[]): number[] => points.flatMap((p) => [p.x, p.y]);
const gear = (h: Helmet): (readonly Point[])[] => (h.band === null ? [h.strap] : [h.strap, h.band]);

export function blend(a: number, b: number, share: number): number {
  const part = (shift: number): number => {
    const [p, q] = [(a >> shift) & 255, (b >> shift) & 255];
    return Math.round(p + (q - p) * share) << shift;
  };
  return part(16) | part(8) | part(0);
}

function trace(g: Graphics, points: readonly Point[]): Graphics {
  points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
  return g;
}

export type Look = 'tipped' | 'print' | 'struck';

export function fallenSpec(look: Look, enemy: boolean, color: number): BakeSpec {
  const kind = enemy ? 'enemy' : 'own';
  const h = helmet(kind, CHIP_HELMET_WIDTH);
  const lines = helmetLines(h.width);
  const strap = (part: readonly Point[]): number => (part === h.strap ? lines.strap : lines.band) * 0.62;
  return {
    key: `fallen:${look}:${kind}:${String(color)}`,
    box: { x: -14, y: -14, width: 28, height: 28 },
    draw(into: Container, tools) {
      const g = into.addChild(new Graphics());
      const dome = flat(h.dome);
      if (look === 'tipped') {
        const edge = blend(DARK_PLATE, color, 0.86);
        for (const part of gear(h)) trace(g, part).stroke({ width: strap(part) + 2.4, color: CASING, alpha: 0.7, cap: 'round', join: 'round' });
        g.poly(dome).stroke({ width: 3.4, color: CASING, alpha: 0.7, join: 'round' });
        g.poly(dome).fill(blend(DARK_PLATE, color, 0.4));
        for (const part of gear(h)) trace(g, part).stroke({ width: tools.hair(strap(part)), color: edge, cap: 'round', join: 'round' });
        g.poly(dome).stroke({ width: tools.hair(1.2), color: edge, join: 'round' });
        return;
      }
      if (look === 'print') {
        g.poly(dome).fill({ color: CASING, alpha: 0.5 });
        for (const [a, b] of hatchAcross(h.dome, enemy ? -Math.PI / 4 : 0, 3)) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        g.stroke({ width: tools.hair(0.9), color: CASING, alpha: 0.75 });
        for (const part of gear(h)) trace(g, part).stroke({ width: tools.hair(1.1), color, cap: 'round', join: 'round' });
        g.poly(dome).stroke({ width: tools.hair(1.2), color, join: 'round' });
        return;
      }
      const edge = blend(DARK_PLATE, color, 0.9);
      for (const part of gear(h)) trace(g, part).stroke({ width: strap(part) + 2.4, color: CASING, alpha: 0.8, cap: 'round', join: 'round' });
      g.poly(dome).stroke({ width: 3.4, color: CASING, alpha: 0.8, join: 'round' });
      g.poly(dome).fill(blend(DARK_PLATE, color, 0.3));
      for (const part of gear(h)) trace(g, part).stroke({ width: tools.hair(strap(part)), color: edge, cap: 'round', join: 'round' });
      g.poly(dome).stroke({ width: tools.hair(1.2), color: edge, join: 'round' });
      const cut = (width: number, tint: number): void => {
        g.moveTo(-3.6, -5.4).lineTo(3.6, 1.8).moveTo(3.6, -5.4).lineTo(-3.6, 1.8).stroke({ width, color: tint, cap: 'square' });
      };
      cut(3.8, CASING);
      cut(tools.hair(1.5), INK);
    },
  };
}
