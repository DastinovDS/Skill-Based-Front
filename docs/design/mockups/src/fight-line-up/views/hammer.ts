/**
 * A building at work, C Hammer (#1078, chosen by the owner): the charges it costs stand over the roof
 * until all are paid; then a hammer strikes once a second and the wall grows a course with each stroke.
 * Drawn in the caption's css px; `x`, `y` is the middle of the building's 26-unit box.
 */
import type { Graphics } from 'pixi.js';
import type { BuildingKind } from '@client/render/buildingLayout.ts';
import { cornerBounds, parseCut, solidCorners } from '@client/render/cutPath.ts';
import { hatchAcross } from '@client/render/pieceShapes.ts';
import { CASING, DARK_PLATE, INK } from '@client/render/style.ts';
import { easeEngrave, easeSettle } from '@client/theme/tokens.ts';
import { CUT_ICONS, CUT_SOLIDS } from '@client/theme/cutIcons.ts';

export const HAMMER = { size: 25, box: 26 } as const;

const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const solids = new Map<BuildingKind, { x: number; y: number }[]>();
const solidOf = (kind: BuildingKind): { x: number; y: number }[] => {
  const known = solids.get(kind) ?? solidCorners(CUT_SOLIDS[kind] ?? '').map((p) => ({ ...p }));
  solids.set(kind, known);
  return known;
};

/** The part of a shape under the line `y`. */
function below(points: readonly { x: number; y: number }[], y: number): number[] {
  const out: number[] = [];
  points.forEach((a, i) => {
    const b = points[(i + 1) % points.length] as { x: number; y: number };
    if (a.y >= y) out.push(a.x, a.y);
    if (a.y >= y !== b.y >= y) out.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y), y);
  });
  return out;
}

export interface Work {
  readonly kind: BuildingKind;
  readonly color: number;
  /** -1: the building stands left of the name, 1: right of it. */
  readonly dir: -1 | 1;
  /** The charges it costs and those still owed; the seconds of building done, of `total`. */
  readonly cost: number;
  readonly owed: number;
  readonly done: number;
  readonly total: number;
  readonly still: boolean;
}

export function drawWork(g: Graphics, x: number, y: number, w: Work): void {
  const k = HAMMER.size / HAMMER.box;
  const at = (p: { x: number; y: number }): { x: number; y: number } => ({ x: x + p.x * k, y: y + p.y * k });
  const solid = solidOf(w.kind).map(at);
  const flat = solid.flatMap((p) => [p.x, p.y]);
  const flag = w.kind === 'barracks';
  const pole = (width: number, color: number, alpha: number): void => {
    const [a, b] = [at({ x: 0, y: -8.5 }), at({ x: 0, y: -12.5 })];
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width, color, alpha });
  };
  const pennant = [{ x: 0, y: -12.6 }, { x: 4.5, y: -11 }, { x: 0, y: -9.4 }].map(at).flatMap((p) => [p.x, p.y]);
  g.poly(flat).stroke({ width: 5 * k, color: CASING, alpha: 0.92, join: 'miter' });
  if (flag) {
    pole(5 * k, CASING, 0.92);
    g.poly(pennant).stroke({ width: 3.5 * k, color: CASING, alpha: 0.92 });
  }
  g.poly(flat).fill(DARK_PLATE);
  const waits = w.owed > 0;
  const beat = clamp(w.done / w.total) * 10;
  const n = Math.floor(beat);
  const f = beat - n;
  if (!waits) {
    for (const [p, q] of hatchAcross(solid, -Math.PI / 4, 3.1 * k)) g.moveTo(p.x, p.y).lineTo(q.x, q.y);
    g.stroke({ width: 1.05 * k, color: w.color, alpha: 0.8 });
    const b = cornerBounds(solid);
    const share = Math.min(1, (n + (w.still ? 0 : easeSettle(clamp(f / 0.18)))) / 10);
    const level = b.y + b.height * (1 - share);
    const wall = below(solid, level);
    if (wall.length >= 6) g.poly(wall).fill(w.color);
    if (share > 0.01 && share < 1) {
      const xs = wall.filter((_v, i) => i % 2 === 0 && Math.abs((wall[i + 1] ?? 0) - level) < 0.01);
      if (xs.length > 1) g.moveTo(Math.min(...xs), level).lineTo(Math.max(...xs), level).stroke({ width: 1.6, color: INK });
    }
  }
  if (flag) {
    const [a, c] = [at({ x: -3, y: 3 }), 6 * k];
    g.rect(a.x, a.y, c, c);
    if (waits) g.stroke({ width: 1, color: INK, alpha: 0.6 });
    else g.fill(CASING);
  } else {
    for (const s of parseCut(CUT_ICONS[w.kind]).filter((x) => !x.closed))
      s.points.map(at).forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
    g.stroke({ width: waits ? 1 : 1.9 * k, color: waits ? INK : CASING, alpha: waits ? 0.6 : 0.95 });
  }
  g.poly(flat).stroke({ width: 1.35, color: INK, join: 'miter' });
  if (flag) {
    pole(1.4, INK, 1);
    g.poly(pennant).fill(waits ? DARK_PLATE : w.color).stroke({ width: 0.8, color: INK });
  }
  if (waits) {
    for (let j = 0; j < w.cost; j++) {
      const u = j - (w.cost - 1) / 2;
      const cx = x + u * 8.9;
      const cy = y - (flag ? 18 : 16) + u * u * 1.1;
      const h = 4.2;
      g.poly([cx, cy - h - 1.8, cx + h + 1.8, cy, cx, cy + h + 1.8, cx - h - 1.8, cy]).fill(CASING);
      const paid = j < w.cost - w.owed;
      g.poly([cx, cy - h, cx + h, cy, cx, cy + h, cx - h, cy]).fill(paid ? w.color : DARK_PLATE).stroke({ width: 1, color: INK });
    }
    return;
  }
  // The strike lands on the beat; the hammer is lifted slowly and falls fast.
  const lift = w.still ? 0.85 : f < 0.1 ? 0 : f < 0.72 ? easeEngrave((f - 0.1) / 0.62) : 1 - clamp((f - 0.86) / 0.14) ** 2.2;
  const angle = 0.02 + 0.5 * lift;
  const hit = flag ? { x: x + w.dir * 4 * k, y: y - 5.6 * k } : { x: x + (w.dir > 0 ? 6.7 : -5) * k, y: y + (w.dir > 0 ? -10.4 : -5.2) * k };
  if (!w.still && f < 0.22 && n > 0) {
    const e = f / 0.22;
    for (const a of [-2.75, -2.1, -1.2, -0.5]) {
      const [r0, r1] = [4 + 3 * e, 7.5 + 5 * e];
      g.moveTo(hit.x + r0 * Math.cos(a), hit.y + r0 * Math.sin(a)).lineTo(hit.x + r1 * Math.cos(a), hit.y + r1 * Math.sin(a));
    }
    g.stroke({ width: 1.4, color: INK, alpha: 1 - e });
  }
  const hand = { x: hit.x + w.dir * 13.2, y: hit.y - 3.6 };
  const turn = (px: number, py: number): [number, number] => [
    hand.x + w.dir * (px * Math.cos(angle) - py * Math.sin(angle)),
    hand.y + px * Math.sin(angle) + py * Math.cos(angle),
  ];
  const handle = (): Graphics => g.moveTo(...turn(0, 0)).lineTo(...turn(-14, 0));
  const head = [[-17, -5], [-11.4, -5], [-11.4, 4.4], [-12.6, 5.6], [-15.8, 5.6], [-17, 4.4]].flatMap(([a, b]) => turn(a as number, b as number));
  handle().stroke({ width: 5.4, color: CASING, alpha: 0.95 });
  g.poly(head).stroke({ width: 3.8, color: CASING, alpha: 0.95, join: 'miter' });
  handle().stroke({ width: 2.2, color: INK });
  g.poly(head).fill(INK).stroke({ width: 1.2, color: INK });
}
