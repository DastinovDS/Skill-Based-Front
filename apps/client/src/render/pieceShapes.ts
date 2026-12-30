import { Container, Graphics } from 'pixi.js';
import type { BakeSpec, BakeTools } from './bake.ts';
import type { Point } from './camera.ts';
import type { BuildingKind } from './buildingLayout.ts';
import { cornerBounds, parseCut, solidCorners } from './cutPath.ts';
import { BADGE_DOWN, BUILDING, CASING, DARK_PLATE, INK, LOZENGE } from './style.ts';
import { CP_MARK } from '../theme/cpMark.ts';
import { CUT_ICONS, CUT_SOLIDS } from '../theme/cutIcons.ts';
import { scanLines } from '../units/helmet.ts';

// The baked shapes of the Engraved pieces of a city (#847, part 2 of #829): the warehouse lozenges,
// the barracks and the factory (#954, #1065), the charges of a build. Each returns the `BakeSpec` of one look (a bounded key, `bake.ts`); no shadow, no gradient: line and
// hatching on the dark plate, every coloured mark on a dark casing. Mockups: in-game-style-r5.html,
// city-buildings-r2.html.

export const graphics = (into: Container): Graphics => into.addChild(new Graphics());

/** A turned square (a lozenge) of `side` across its flats, round (`x`, `y`). */
function lozengePath(g: Graphics, x: number, y: number, side: number): Graphics {
  const h = (side * Math.SQRT2) / 2;
  return g.poly([x, y - h, x + h, y, x, y + h, x - h, y]);
}

/**
 * One charge (57u): the casing, then the side's `color` (`on`: in stock, paid) or the dark plate
 * with an ink square (`on` false: room, owed); `alpha` dims a place that is not there yet. `k`
 * scales the mark.
 */
function drawLozenge(
  g: Graphics,
  tools: BakeTools,
  at: Point,
  on: boolean,
  color: number,
  k = 1,
  alpha = 1,
): void {
  lozengePath(g, at.x, at.y, LOZENGE.casing * k).fill({ color: CASING, alpha });
  if (on) {
    lozengePath(g, at.x, at.y, LOZENGE.fill * k).fill({ color, alpha });
    return;
  }
  lozengePath(g, at.x, at.y, LOZENGE.fill * k).fill({ color: DARK_PLATE, alpha });
  lozengePath(g, at.x, at.y, LOZENGE.hollow * k).stroke({
    width: tools.hair(LOZENGE.line),
    color: INK,
    alpha: LOZENGE.lineAlpha * alpha,
    join: 'miter',
  });
}

// --- The barracks and the factory (#954) ----------------------------------------------------------------

/** Lines at `angle` (radians on screen) `pitch` apart across a closed outline: an owner's hatch. */
export function hatchAcross(
  polygon: readonly Point[],
  angle: number,
  pitch: number,
): [Point, Point][] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  // Turn the outline so the hatch is horizontal, cut it, and turn the cuts back.
  const turned = polygon.map((p) => ({ x: p.x * c + p.y * s, y: -p.x * s + p.y * c }));
  const back = (p: Point): Point => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c });
  return scanLines(turned, pitch).map(([a, b]) => [back(a), back(b)]);
}

/**
 * The chords of a closed outline at the heights `ys`: where a horizontal line across it is inside
 * (the rules of an icon's solid).
 */
export function chordsAt(polygon: readonly Point[], ys: readonly number[]): [Point, Point][] {
  const out: [Point, Point][] = [];
  for (const y of ys) {
    const xs: number[] = [];
    polygon.forEach((p, i) => {
      const q = polygon[(i + 1) % polygon.length] ?? p;
      if (p.y > y !== q.y > y) xs.push(p.x + ((y - p.y) * (q.x - p.x)) / (q.y - p.y));
    });
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const from = xs[k];
      const to = xs[k + 1];
      if (from !== undefined && to !== undefined)
        out.push([
          { x: from, y },
          { x: to, y },
        ]);
    }
  }
  return out;
}

/** Half the icon's 26-unit box with room for its casing and the flag of the barracks. */
export const ICON_REACH = 16;

export const solidOf = (kind: BuildingKind): Point[] => solidCorners(CUT_SOLIDS[kind] ?? '');

export const flat = (points: readonly Point[]): number[] => points.flatMap((p) => [p.x, p.y]);

/** The inner contour of an opponent's building, as the second ring of its city (`CUT_SOLIDS` moved in). */
const INNER: Readonly<Record<BuildingKind, string>> = {
  barracks: 'M-6.8 6.8 V-0.05 L0 -5.7 L6.8 -0.05 V6.8 Z',
  factory: 'M-7.8 6.8 V-0.4 L-2.8 -3.9 V-0.4 L2.2 -3.9 V-0.4 L2.8 -0.8 V-7.8 H6.3 V6.8 Z',
};

/** The pennant of the barracks (`CUT_ICONS`), its own closed shape in the owner's colour. */
const PENNANT = [0, -12.6, 4.5, -11, 0, -9.4];

/** The pole of the barracks' flag. */
function pole(g: Graphics, kind: BuildingKind, width: number, color: number, alpha: number): void {
  g.moveTo(0, cornerBounds(solidOf(kind)).y)
    .lineTo(0, PENNANT[1] ?? 0)
    .stroke({ width, color, alpha, cap: 'butt' });
}

/** The dark casing under a building: round its solid, its pole and its pennant. */
export function drawCasing(g: Graphics, kind: BuildingKind): void {
  const { body } = BUILDING;
  const dark = { color: CASING, alpha: body.casingAlpha };
  g.poly(flat(solidOf(kind))).stroke({ width: body.casing, ...dark, join: 'miter' });
  if (kind !== 'barracks') return;
  const wide = body.casing * body.flag.casing;
  pole(g, kind, body.flag.pole + wide, CASING, body.casingAlpha);
  g.poly(PENNANT)
    .fill(dark)
    .stroke({ width: wide, ...dark, join: 'round' });
}

/** The openings of a building: the subpaths of its icon that are neither its solid nor the flag. */
export function drawOpenings(
  g: Graphics,
  kind: BuildingKind,
  line: { width: number; color: number; alpha: number },
): void {
  const { y } = cornerBounds(solidOf(kind));
  for (const { points, closed } of parseCut(CUT_ICONS[kind])) {
    if (closed || points.some((p) => p.y < y)) continue;
    points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
  }
  g.stroke({ ...line, cap: 'butt', join: 'miter' });
}

/** The ink edge of a building, `width` wide, and the barracks' flag, its pennant filled with `pennant`. */
export function drawEdge(g: Graphics, kind: BuildingKind, width: number, pennant: number): void {
  const { flag } = BUILDING.body;
  g.poly(flat(solidOf(kind))).stroke({ width, color: INK, join: 'miter' });
  if (kind !== 'barracks') return;
  pole(g, kind, flag.pole, INK, 1);
  g.poly(PENNANT).fill(pennant).stroke({ width: flag.line, color: INK, join: 'round' });
}

/**
 * A building that stands (C "Title", #1065): the menu's icon in the helmet's material. The side's
 * `color` is the body on a dark casing with a fine ink edge, the door and the windows are cut dark;
 * own under level rules, the opponent's (`enemy`) under rules at 45 degrees with an inner contour, so
 * the side reads in grey too. Baked at its size on screen (css px), its origin the middle of the box; its
 * lines keep their widths at every pixel density: as wide as the hairlines of the map, the two ink
 * lines of an opponent's would close over its colour at density 1.
 */
export function buildingSpec(kind: BuildingKind, color: number, enemy: boolean): BakeSpec {
  const k = BUILDING.size / BUILDING.box;
  const reach = ICON_REACH * k;
  return {
    key: `building:${kind}:${String(color)}:${enemy ? 'e' : 'o'}`,
    box: { x: -reach, y: -reach, width: 2 * reach, height: 2 * reach },
    draw(into) {
      const { body } = BUILDING;
      const solid = solidOf(kind);
      const bounds = cornerBounds(solid);
      const g = graphics(into);
      g.scale.set(k);
      drawCasing(g, kind);
      g.poly(flat(solid)).fill(color);
      if (enemy) {
        for (const [a, b] of hatchAcross(solid, -Math.PI / 4, body.enemy.pitch))
          g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        g.stroke({ width: body.enemy.width, color: CASING, alpha: body.enemy.alpha });
      } else {
        const { first, step, open, width, alpha } = body.own;
        const ground = bounds.y + bounds.height;
        const ys: number[] = [];
        for (let y = ground - first; y > bounds.y; y -= step + (ground - y) * open) ys.push(y);
        for (const [a, b] of chordsAt(solid, ys)) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        g.stroke({ width, color: CASING, alpha });
      }
      drawOpenings(g, kind, { ...body.opening, color: CASING });
      if (enemy) {
        const { width, alpha } = body.inner;
        g.poly(flat(solidCorners(INNER[kind]))).stroke({
          width,
          color: INK,
          alpha,
          join: 'miter',
        });
      }
      drawEdge(g, kind, body.edge, color);
    },
  };
}

// --- The charges of a build ----------------------------------------------------------------------------

/**
 * One paid charge alone (#872): the lozenge that flies into a build, at `k` of its warehouse size (the view scales the sprite down from there).
 */
export function chargeSpec(color: number, k: number): BakeSpec {
  const h = (LOZENGE.casing * k * Math.SQRT2) / 2 + 1;
  return {
    key: `charge:${String(color)}:${String(k)}`,
    box: { x: -h, y: -h, width: 2 * h, height: 2 * h },
    draw(into, tools) {
      drawLozenge(graphics(into), tools, { x: 0, y: 0 }, true, color, k);
    },
  };
}

/** One owed charge (hollow) or paid one (solid) of a build's row, at `k` of its warehouse size. */
export function owedSpec(on: boolean, color: number, k: number): BakeSpec {
  const h = (LOZENGE.casing * k * Math.SQRT2) / 2 + 1;
  return {
    key: `owed:${on ? 'paid' : 'owed'}:${String(color)}:${String(k)}`,
    box: { x: -h, y: -h, width: 2 * h, height: 2 * h },
    draw(into, tools) {
      drawLozenge(graphics(into), tools, { x: 0, y: 0 }, on, color, k);
    },
  };
}

/**
 * The CP do not pay the next walk to a rally point now (#930): the CP mark in red with a down chevron, `size`
 * px square, centred. A walk not paid is told by the strip under the bar (#930, C3), not here (#765).
 */
export function cpShortSpec(size: number): BakeSpec {
  const { box, shapes, casing } = CP_MARK;
  const k = size / box.width;
  const h = size / 2;
  return {
    key: `cp-short:${String(size)}`,
    // The chevron stands after the mark, up and to the right.
    box: { x: -h - 1, y: -h - 1, width: 2 * h + 1 + 0.8 * h, height: 2 * h + 2 },
    draw(into) {
      const g = graphics(into);
      const place = (shape: readonly number[]): number[] =>
        shape.map((v, i) => (i % 2 === 0 ? (v - box.x) * k - h : (v - box.y) * k - h));
      for (const shape of shapes) {
        g.poly(place(shape)).stroke({
          width: casing.width * k,
          color: casing.color,
          join: 'miter',
        });
      }
      for (const shape of shapes) g.poly(place(shape)).fill(BADGE_DOWN);
      const c = graphics(into);
      const x = h * 1.15;
      const y = -h * 0.55;
      const w = h * 0.45;
      for (const [tone, width] of [
        [CASING, 3],
        [BADGE_DOWN, 1.4],
      ] as const) {
        c.moveTo(x - w, y - w / 2)
          .lineTo(x, y + w / 2)
          .lineTo(x + w, y - w / 2)
          .stroke({ width, color: tone, join: 'miter' });
      }
    },
  };
}
