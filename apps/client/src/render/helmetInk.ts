/**
 * How the parts of a helmet are inked (Engraved, #847; Soft, #1077; the fallen, #1110), for the baked
 * sprites of the match (`bakedShapes.ts`) and for the picture behind the menu (`app/menuLines.ts`).
 * Around the origin, facing right. No PixiJS: whatever they are drawn on is a `Pen`.
 */
import { helmet, helmetLines, type Helmet, type HelmetKind } from '../units/helmet.ts';
import type { Point } from './camera.ts';
import { hatchAcross } from './hatch.ts';
import type { Hair, Pen } from './pen.ts';
import { CASING, DARK_PLATE, HELMET_ENGRAVED, INK } from './style.ts';

const flat = (points: readonly Point[]): number[] => points.flatMap((p) => [p.x, p.y]);

/** A polyline (the strap, the brim) into `g`, to be stroked. */
export function polyline<P extends Pen>(g: P, points: readonly Point[]): P {
  const [first, ...rest] = points;
  if (first === undefined) return g;
  g.moveTo(first.x, first.y);
  for (const p of rest) g.lineTo(p.x, p.y);
  return g;
}

/** The lines of a helmet under the dome: the strap, then the brim (own). */
export function gear(h: Helmet): (readonly Point[])[] {
  return h.band === null ? [h.strap] : [h.strap, h.band];
}

/** The casing (`grow` over 0) or the colour of the parts under a dome, `k` times their weight. */
function under(g: Pen, h: Helmet, color: number, grow: number, hair: Hair, k = 1): void {
  const lines = helmetLines(h.width);
  for (const part of gear(h)) {
    const w = (part === h.strap ? lines.strap : lines.band) * HELMET_ENGRAVED.gear * k;
    polyline(g, part).stroke({
      width: grow > 0 ? w + grow * 0.8 : hair(w),
      color,
      cap: 'round',
      join: 'round',
    });
  }
}

/** `share` of `color` in the dark plate. */
export function shade(color: number, share: number): number {
  const part = (shift: number): number => {
    const [a, b] = [(DARK_PLATE >> shift) & 0xff, (color >> shift) & 0xff];
    return Math.round(a + (b - a) * share) << shift;
  };
  return part(16) | part(8) | part(0);
}

/** Width of the helmet of one unit in a line-up at scale 1, px. */
export const CHIP_HELMET_WIDTH = 20;

/**
 * The inside of a dome without a charge, Soft (#1077, ui-style 86): a faint ground in the side's
 * colour under rules of it, the own ones level, the opponent's leaning, as their land is ruled.
 */
function spentDome(g: Pen, h: Helmet, kind: HelmetKind, color: number, hair: Hair): void {
  const S = HELMET_ENGRAVED.spent;
  g.poly(flat(h.dome)).fill(shade(color, S.ground));
  // A big helmet has the same rules a little further apart, not more of them.
  const k = Math.max(1, h.width / CHIP_HELMET_WIDTH) ** 0.5;
  for (const [a, b] of hatchAcross(h.dome, kind === 'own' ? 0 : -Math.PI / 4, S.pitch * k))
    g.moveTo(a.x, a.y).lineTo(b.x, b.y);
  g.stroke({ width: hair(S.width * k), color: shade(color, S.rule) });
}

/** The outline of the dome of a big helmet: a little heavier than that of a small one. */
const BIG_EDGE = HELMET_ENGRAVED.spent.edge * 1.15;

/**
 * The back of a big helmet (`helmetBackSpec`): the casing, the dome without a charge in an outline of the
 * side's `color`, the strap and the brim in ink, or in the colour when no unit has a charge (`spent`).
 */
export function inkHelmetBack(
  g: Pen,
  h: Helmet,
  kind: HelmetKind,
  color: number,
  spent: boolean,
  casing: number,
  hair: Hair,
): void {
  const dome = flat(h.dome);
  under(g, h, CASING, casing, hair);
  g.poly(dome).stroke({ width: casing * 0.9, color: CASING, join: 'round' });
  spentDome(g, h, kind, color, hair);
  if (spent) under(g, h, color, 0, hair, HELMET_ENGRAVED.spent.gear);
  else under(g, h, INK, 0, hair);
  g.poly(dome).stroke({ width: hair(BIG_EDGE), color, join: 'round' });
}

/** The charge of a big helmet (`helmetLevelSpec`): the whole dome, to be cut at the level. */
export function inkHelmetLevel(g: Pen, h: Helmet, color: number, hair: Hair): void {
  g.poly(flat(h.dome))
    .fill(color)
    .stroke({ width: hair(BIG_EDGE), color: INK, join: 'round' });
}

/** The helmet of one unit in a line-up (`helmetChipSpec`). */
export function inkChip(
  g: Pen,
  state: 'charged' | 'empty',
  kind: HelmetKind,
  color: number,
  hair: Hair,
): void {
  const h = helmet(kind, CHIP_HELMET_WIDTH);
  const E = HELMET_ENGRAVED;
  const dome = flat(h.dome);
  under(g, h, CASING, E.casing, hair);
  g.poly(dome).stroke({ width: E.casing * 0.9, color: CASING, join: 'round' });
  if (state === 'charged') {
    g.poly(dome).fill(color);
    under(g, h, INK, 0, hair);
    g.poly(dome).stroke({ width: hair(E.edge), color: INK, join: 'round' });
    return;
  }
  spentDome(g, h, kind, color, hair);
  under(g, h, color, 0, hair, E.spent.gear);
  g.poly(dome).stroke({ width: hair(E.spent.edge), color, join: 'round' });
}

/** The fallen (ui-style 91): shares of the colour in the dark plate, and the strokes, px. */
export const FALLEN_LOOK = {
  inside: 0.3,
  outline: 0.9,
  edge: 1.2,
  gear: 1.13,
  /** The thin dark rim that lifts it off the ground, not the casing of a living unit. */
  rim: { width: 3.4, alpha: 0.8 },
  /** Half the cross, its middle over the origin, the ink and the dark cut it lies in. */
  cross: { half: 3.6, y: -1.8, ink: 1.5, cut: 3.8 },
} as const;

/** The rim of a fallen helmet: one shape of one strength (`rim.alpha`), its strokes lie over each other. */
export function inkFallenRim(g: Pen, kind: HelmetKind, hair: Hair): void {
  const h = helmet(kind, CHIP_HELMET_WIDTH);
  under(g, h, CASING, 3, hair, FALLEN_LOOK.gear);
  g.poly(flat(h.dome)).stroke({ width: FALLEN_LOOK.rim.width, color: CASING, join: 'round' });
}

/** A fallen helmet over its rim (`fallenSpec`): dim, with a small ink cross. */
export function inkFallen(g: Pen, kind: HelmetKind, color: number, hair: Hair): void {
  const L = FALLEN_LOOK;
  const h = helmet(kind, CHIP_HELMET_WIDTH);
  const dome = flat(h.dome);
  const outline = shade(color, L.outline);
  g.poly(dome).fill(shade(color, L.inside));
  under(g, h, outline, 0, hair, L.gear);
  g.poly(dome).stroke({ width: hair(L.edge), color: outline, join: 'round' });
  const { half, y, ink, cut } = L.cross;
  for (const [width, tint] of [
    [cut, CASING],
    [hair(ink), INK],
  ] as const)
    g.moveTo(-half, y - half)
      .lineTo(half, y + half)
      .moveTo(half, y - half)
      .lineTo(-half, y + half)
      .stroke({ width, color: tint, cap: 'square' });
}
