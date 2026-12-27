/**
 * The client's baked shapes with the three looks of a helmet's charge (round 3). One rule for the small
 * helmet of a line-up and for the big one with its number, so a charge looks the same in a fight and
 * outside it:
 *
 * - `dark`: what has a charge is solid in the player's colour behind an ivory edge, as today; what has
 *   none is dark inside, and the colour stays in the outline only. No ivory there: the helmet is out.
 * - `gem`: the same, and a charged helmet of a line-up carries the charge of the store in its dome.
 * - `hatch`: the client as it is.
 */
import type { Container } from 'pixi.js';
import { Graphics } from 'pixi.js';
import type { BakeSpec, BakeTools } from '@client/render/bake.ts';
import type { ChipState } from '@client/render/fightFx.ts';
import { CASING, DARK_PLATE, HELMET_ENGRAVED, INK, LOZENGE } from '@client/render/style.ts';
import { helmet, helmetLines, type Helmet, type HelmetKind, type Point } from '@client/units/helmet.ts';
import * as real from 'real:bakedShapes';
import { look } from '../look.ts';

export * from 'real:bakedShapes';

/** The outline of a spent helmet, units: heavier than the ivory edge, since it is all that is left of the colour. */
const OUT = { edge: 1.7, gear: 1.15 } as const;
/** The charge in the dome: the lozenge of the store, against the size it has there. */
const GEM = 0.92;

const E = HELMET_ENGRAVED;
const flat = (points: readonly Point[]): number[] => points.flatMap((p) => [p.x, p.y]);
const gear = (h: Helmet): (readonly Point[])[] => (h.band === null ? [h.strap] : [h.strap, h.band]);

function line(g: Graphics, points: readonly Point[]): Graphics {
  points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
  return g;
}

/** The parts under a dome: their casing or their colour. */
function under(g: Graphics, h: Helmet, color: number, grow: number, tools: BakeTools, k = 1): void {
  const lines = helmetLines(h.width);
  for (const part of gear(h)) {
    const w = (part === h.strap ? lines.strap : lines.band) * E.gear * k;
    line(g, part).stroke({ width: grow > 0 ? w + grow * 0.8 : tools.hair(w), color, cap: 'round', join: 'round' });
  }
}

export function helmetChipSpec(state: ChipState, enemy: boolean, color: number): BakeSpec {
  const base = real.helmetChipSpec(state, enemy, color);
  if (look.piece === 'hatch' || state === 'killed') return base;
  const h = helmet(enemy ? 'enemy' : 'own', real.CHIP_HELMET_WIDTH);
  if (state === 'charged') {
    if (look.piece !== 'gem') return base;
    return {
      ...base,
      key: `${base.key}:gem`,
      draw(into, tools) {
        base.draw(into, tools);
        const g = into.addChild(new Graphics());
        const { x, y } = h.middle;
        const gem = (r: number): Graphics => g.poly([x, y - r, x + r, y, x, y + r, x - r, y]);
        gem((LOZENGE.casing / Math.SQRT2) * GEM).fill(CASING);
        gem((LOZENGE.fill / Math.SQRT2) * GEM).fill(color);
      },
    };
  }
  return {
    ...base,
    key: `${base.key}:out`,
    draw(into, tools) {
      const g = into.addChild(new Graphics());
      under(g, h, CASING, E.casing, tools);
      g.poly(flat(h.dome)).stroke({ width: E.casing * 0.9, color: CASING, join: 'round' });
      g.poly(flat(h.dome)).fill(DARK_PLATE);
      under(g, h, color, 0, tools, OUT.gear);
      g.poly(flat(h.dome)).stroke({ width: tools.hair(OUT.edge), color, join: 'round' });
    },
  };
}

/** The back of the big helmet: without a charge it is the same dark dome in the same outline. */
export function helmetBackSpec(kind: HelmetKind, width: number, color: number, style: 'solid' | 'dashed', inside: boolean): BakeSpec {
  const base = real.helmetBackSpec(kind, width, color, style, inside);
  if (look.piece === 'hatch' || style === 'dashed') return base;
  const h = helmet(kind, width);
  const spent = look.spent;
  return {
    key: `${base.key}:out${spent ? ':all' : ''}`,
    box: base.box,
    draw(into: Container, tools: BakeTools) {
      const g = into.addChild(new Graphics());
      const casing = E.casing + (inside ? E.inside : 0);
      under(g, h, CASING, casing, tools);
      g.poly(flat(h.dome)).stroke({ width: casing * 0.9, color: CASING, join: 'round' });
      g.poly(flat(h.dome)).fill(DARK_PLATE);
      under(g, h, spent ? color : INK, 0, tools, spent ? OUT.gear : 1);
      g.poly(flat(h.dome)).stroke({ width: tools.hair(OUT.edge * 1.15), color, join: 'round' });
    },
  };
}

/** The charge of the big helmet: the solid part brings its ivory edge with it (it is cut at the level). */
export function helmetLevelSpec(kind: HelmetKind, width: number, color: number): BakeSpec {
  const base = real.helmetLevelSpec(kind, width, color);
  if (look.piece === 'hatch') return base;
  const h = helmet(kind, width);
  const grow = 1.2;
  return {
    key: `${base.key}:lit`,
    box: { x: base.box.x - grow, y: base.box.y, width: base.box.width + 2 * grow, height: base.box.height },
    draw(into: Container, tools: BakeTools) {
      const g = into.addChild(new Graphics());
      g.poly(flat(h.dome)).fill(color).stroke({ width: tools.hair(OUT.edge * 1.15), color: INK, join: 'round' });
    },
  };
}

export function helmetFrontSpec(kind: HelmetKind, width: number, color: number, style: 'solid' | 'dashed'): BakeSpec {
  const base = real.helmetFrontSpec(kind, width, color, style);
  // The edge is part of the dark dome and of the solid charge: nothing is left for a layer of its own.
  return look.piece === 'hatch' || style === 'dashed' ? base : { key: `${base.key}:none`, box: base.box, draw: () => undefined };
}
