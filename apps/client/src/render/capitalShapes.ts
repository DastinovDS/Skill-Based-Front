/**
 * The seal of the own capital in danger as baked shapes (#1089, ui-style 92): the disc of an empty capital
 * with its star, and round it a fine ring, broken when the enemy is coming and whole in a fight.
 */
import { Graphics } from 'pixi.js';
import type { BakeSpec } from './bake.ts';
import { circleBox } from './shading.ts';
import { CASING, DARK_PLATE, INK } from './style.ts';

/** The dark disc under it reaches `casing` px past the ring; the disc and the star as parts of the radius. */
const LOOK = { casing: 3.2, alpha: 0.92, disc: 0.76, star: 0.74, inner: 0.33 } as const;
/** The ring: its pieces and the part of each that is open, its width on the map and at the edge of the screen. */
const RING = { pieces: 6, open: 0.3, width: 1.6, large: 2, largeFrom: 18 } as const;

/** The disc in the player's colour, `radius` the one of the ring. */
export function sealSpec(radius: number, color: number): BakeSpec {
  return {
    key: `capital-seal:${String(radius)}:${String(color)}`,
    box: circleBox(radius + LOOK.casing + 1),
    draw(into, tools) {
      const g = into.addChild(new Graphics());
      const r = radius * LOOK.disc;
      g.circle(0, 0, radius + LOOK.casing).fill({ color: CASING, alpha: LOOK.alpha });
      g.circle(0, 0, r).fill(color);
      g.star(0, r * 0.04, 5, r * LOOK.star, r * LOOK.inner, -Math.PI / 2)
        .fill(DARK_PLATE)
        .stroke({ width: tools.hair(1), color: INK, join: 'miter' });
    },
  };
}

/** The ring, white: the sign tints it. */
export function sealRingSpec(radius: number, whole: boolean): BakeSpec {
  return {
    key: `capital-ring:${String(radius)}:${whole ? 'whole' : 'broken'}`,
    box: circleBox(radius + 2),
    draw(into, tools) {
      const g = into.addChild(new Graphics());
      const width = tools.hair(radius >= RING.largeFrom ? RING.large : RING.width);
      if (whole) {
        g.circle(0, 0, radius).stroke({ width, color: 0xffffff });
        return;
      }
      const turn = (2 * Math.PI) / RING.pieces;
      for (let i = 0; i < RING.pieces; i++) {
        const from = (i + RING.open / 2) * turn - Math.PI / 2;
        const to = (i + 1 - RING.open / 2) * turn - Math.PI / 2;
        g.moveTo(Math.cos(from) * radius, Math.sin(from) * radius).arc(0, 0, radius, from, to);
      }
      g.stroke({ width, color: 0xffffff });
    },
  };
}
