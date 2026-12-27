import { GraphicsContext } from 'pixi.js';
import { CUT_ICONS, CUT_SOLIDS } from '@client/theme/cutIcons.ts';
import type { BuildingKind } from '@client/render/buildingLayout.ts';
import { cornerBounds, parseCut, solidCorners } from '@client/render/cutPath.ts';
import { chordsAt, hatchAcross } from '@client/render/pieceShapes.ts';
import { CASING, DARK_PLATE, INK } from '@client/render/style.ts';

/** The buildings of C Title (#1065): the icon's box is 26 units, drawn 20 css px at every zoom. */
export const TITLE_ICON = { box: 26, size: 20, gap: 4, half: 0.44, lift: -1.2 } as const;

const contexts = new Map<string, GraphicsContext>();

/** The city menu's icon in the helmet's material: the side's solid colour, ruled, on a dark casing. */
export function titleIcon(kind: BuildingKind, color: number, enemy: boolean): GraphicsContext {
  const key = `${kind}:${String(color)}:${String(enemy)}`;
  const made = contexts.get(key);
  if (made !== undefined) return made;
  const g = new GraphicsContext();
  const solid = solidCorners(CUT_SOLIDS[kind] ?? '');
  const flat = solid.flatMap((p) => [p.x, p.y]);
  const lines = parseCut(CUT_ICONS[kind]).filter((s) => !s.closed);
  const trace = (points: readonly { x: number; y: number }[]): void => {
    points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
  };
  g.poly(flat).stroke({ width: 5, color: CASING, alpha: 0.92, join: 'miter' });
  if (kind === 'barracks') {
    g.moveTo(0, -8.5).lineTo(0, -12.5).stroke({ width: 5, color: CASING, alpha: 0.92 });
    g.poly([0, -12.6, 4.5, -11, 0, -9.4]).stroke({ width: 3.5, color: CASING, alpha: 0.92 });
  }
  g.poly(flat).fill(DARK_PLATE);
  g.poly(flat).fill(color);
  const b = cornerBounds(solid);
  if (enemy) {
    for (const [p, q] of hatchAcross(solid, -Math.PI / 4, 2.3)) g.moveTo(p.x, p.y).lineTo(q.x, q.y);
    g.stroke({ width: 0.8, color: CASING, alpha: 0.55 });
  } else {
    const ys: number[] = [];
    for (let y = b.y + b.height - 1.1; y > b.y; y -= 1.7 + (b.y + b.height - y) * 0.09) ys.push(y);
    for (const [p, q] of chordsAt(solid, ys)) g.moveTo(p.x, p.y).lineTo(q.x, q.y);
    g.stroke({ width: 0.6, color: CASING, alpha: 0.35 });
  }
  // The door and the windows, cut dark.
  if (kind === 'barracks') g.rect(-3, 3, 6, 6).fill(CASING);
  else {
    for (const s of lines) trace(s.points);
    g.stroke({ width: 1.9, color: CASING, alpha: 0.95 });
  }
  g.poly(flat).stroke({ width: 1.7, color: INK, join: 'miter' });
  if (kind === 'barracks') {
    g.moveTo(0, -8.5).lineTo(0, -12.5).stroke({ width: 1.7, color: INK });
    g.poly([0, -12.6, 4.5, -11, 0, -9.4]).fill(color).stroke({ width: 1, color: INK });
  }
  contexts.set(key, g);
  return g;
}
