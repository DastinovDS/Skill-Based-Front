import type { BakeSpec } from './bake.ts';
import type { BuildingKind } from './buildingLayout.ts';
import { cornerBounds } from './cutPath.ts';
import {
  drawCasing,
  drawEdge,
  drawOpenings,
  flat,
  graphics,
  ICON_REACH,
  solidOf,
} from './pieceShapes.ts';
import { hatchAcross } from './hatch.ts';
import { BUILD_WORK, BUILDING, CASING, DARK_PLATE, INK } from './style.ts';
import { ENGRAVED } from '../theme/tokens.ts';

// The baked shapes of a build at work (#1078, C "Hammer", ui-style 82), css px at the size of a build:
// the building that waits, the ruled ground and the front of one whose time runs, its solid, the hammer
// and the sparks. A build in motion moves, turns, crops and fades these sprites; nothing is drawn per frame.

const K = BUILD_WORK.size / BUILDING.box;
const REACH = ICON_REACH * K;
const HOUSE = { x: -REACH, y: -REACH, width: 2 * REACH, height: 2 * REACH };

/** A build that owes charges: the building not there yet, a dark body with its edge, door and windows in ink. */
export function waitingSpec(kind: BuildingKind): BakeSpec {
  return {
    key: `build-waiting:${kind}`,
    box: HOUSE,
    draw(into, tools) {
      const g = graphics(into);
      g.scale.set(K);
      drawCasing(g, kind);
      g.poly(flat(solidOf(kind))).fill(DARK_PLATE);
      const { width, alpha } = BUILD_WORK.opening;
      drawOpenings(g, kind, { width: tools.hair(width * K) / K, color: INK, alpha });
      drawEdge(g, kind, BUILD_WORK.edge, DARK_PLATE);
    },
  };
}

/** The ground of a build whose time runs: the dark body under the owner's hatch of "still to come". */
export function risingSpec(kind: BuildingKind, color: number): BakeSpec {
  return {
    key: `build-rising:${kind}:${String(color)}`,
    box: HOUSE,
    draw(into) {
      const g = graphics(into);
      g.scale.set(K);
      drawCasing(g, kind);
      const solid = solidOf(kind);
      g.poly(flat(solid)).fill(DARK_PLATE);
      const { pitch, width, alpha } = BUILD_WORK.hatch;
      for (const [a, b] of hatchAcross(solid, -Math.PI / 4, pitch))
        g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      g.stroke({ width, color, alpha });
    },
  };
}

/** The solid of a building in `color`: the wall already up and its ivory line, cropped from the ground. */
export function wallSpec(kind: BuildingKind, color: number): BakeSpec {
  const { x, y, width, height } = cornerBounds(solidOf(kind));
  return {
    key: `build-wall:${kind}:${String(color)}`,
    box: { x: x * K, y: y * K, width: width * K, height: height * K },
    draw(into) {
      const g = graphics(into);
      g.scale.set(K);
      g.poly(flat(solidOf(kind))).fill(color);
    },
  };
}

/** The front of a build whose time runs, over the wall: the openings cut dark, the edge, the flag not raised yet. */
export function buildFrontSpec(kind: BuildingKind): BakeSpec {
  return {
    key: `build-front:${kind}`,
    box: HOUSE,
    draw(into) {
      const g = graphics(into);
      g.scale.set(K);
      drawOpenings(g, kind, { ...BUILDING.body.opening, color: CASING });
      drawEdge(g, kind, BUILD_WORK.edge, DARK_PLATE);
    },
  };
}

/** The dot in the next charge due: a small ink lozenge, `k` of its size on the map. */
export function dueSpec(k: number): BakeSpec {
  const { side, due } = BUILD_WORK.charges;
  const h = (side * due.side * k * Math.SQRT2) / 2;
  return {
    key: `build-due:${String(k)}`,
    box: { x: -h - 1, y: -h - 1, width: 2 * h + 2, height: 2 * h + 2 },
    draw(into) {
      graphics(into).poly([0, -h, h, 0, 0, h, -h, 0]).fill(INK);
    },
  };
}

/** How much larger than on the map the hammer is baked: it turns, so its texels never sit on the pixels. */
export const HAMMER_BAKED = 2;

/**
 * The hammer, level, its head to the left: the hand holds the end of the handle at the origin. Drawn
 * at `HAMMER_BAKED` of its size (the view scales it down).
 */
export function hammerSpec(): BakeSpec {
  const head = [-17, -5, -11.4, -5, -11.4, 4.4, -12.6, 5.6, -15.8, 5.6, -17, 4.4];
  const k = HAMMER_BAKED;
  return {
    key: 'build-hammer',
    box: { x: -20 * k, y: -8 * k, width: 21 * k, height: 16.5 * k },
    draw(into) {
      const g = graphics(into);
      g.scale.set(k);
      const dark = { color: CASING, alpha: 0.95 };
      g.moveTo(0, 0)
        .lineTo(-14, 0)
        .stroke({ width: 5.4, ...dark, cap: 'butt' });
      g.poly(head).stroke({ width: 3.8, ...dark, join: 'miter' });
      g.moveTo(0, 0).lineTo(-14, 0).stroke({ width: 2.2, color: INK, cap: 'butt' });
      g.poly(head).fill(INK).stroke({ width: 1.25, color: INK, join: 'miter' });
    },
  };
}

/** Rays from `from` to `to` px round the origin at `angles`: ivory, on a dark casing where `cased`. */
function raysSpec(
  key: string,
  angles: readonly number[],
  from: number,
  to: number,
  cased: boolean,
): BakeSpec {
  const reach = to + 3;
  return {
    key,
    box: { x: -reach, y: -reach, width: 2 * reach, height: 2 * reach },
    draw(into, tools) {
      const g = graphics(into);
      const rays = (): void => {
        for (const a of angles)
          g.moveTo(from * Math.cos(a), from * Math.sin(a)).lineTo(
            to * Math.cos(a),
            to * Math.sin(a),
          );
      };
      if (cased) {
        rays();
        g.stroke({ width: 3.4, color: CASING, alpha: 0.7, cap: 'butt' });
      }
      rays();
      g.stroke({ width: tools.hair(1.5), color: ENGRAVED.ink, cap: 'butt' });
    },
  };
}

/** How the sparks fly: they are baked at the middle of their way and scaled from `from` to `to`. */
export const SPARKS = { from: 0.75, to: 1.25 } as const;

/** The sparks of one stroke, round the place the hammer hits. */
export function strikeSparksSpec(): BakeSpec {
  return raysSpec('build-sparks', [-2.75, -2.1, -1.2, -0.5], 5.5, 10, false);
}

/** The burst of the last stroke: ten rays over the upper half round the building. */
export function finishBurstSpec(): BakeSpec {
  const angles = Array.from({ length: 10 }, (_, i) => -Math.PI * (0.02 + (i * 0.96) / 9));
  return raysSpec('build-burst', angles, 16.5, 22, true);
}
