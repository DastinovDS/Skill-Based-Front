/** The brushes of the new hand on the map: what the replaced lines of the client (`PATCHES` in build.mjs) call. */
import { Graphics, type Container, type Text, type TextStyleOptions } from 'pixi.js';
import { chevronHalfWidth, drawBonusChevron } from '@client/render/bonusChevron.ts';
import { patternMarks } from '@client/render/patternLayout.ts';
import { CASING, CUT, DARK_PLATE, INK } from '@client/render/style.ts';
import type { MapFile } from '@client/protocol.gen.ts';
import type { Point } from '@client/render/camera.ts';
import { hand } from './hand.ts';

export const TEXT = "'EB Garamond', Georgia, serif";
export const DISPLAY = "Cinzel, 'Times New Roman', serif";
const halo = (width: number): TextStyleOptions['stroke'] => ({ color: CUT, width, join: 'round' });

// --- Names -----------------------------------------------------------------------------------------

/** The type of a name, and how far its line is moved so that it stands where today's does, css px. */
export function nameStyle(kind: 'city' | 'province', today: TextStyleOptions): TextStyleOptions {
  if (hand.names === 'now') return today;
  if (kind === 'province') return { fontFamily: TEXT, fontSize: 16, fontWeight: '600', fill: INK, stroke: halo(3), padding: 3 };
  return hand.names === 'A'
    ? { fontFamily: TEXT, fontSize: 17, fontWeight: '700', fill: INK, stroke: halo(3.2), padding: 3 }
    : { fontFamily: DISPLAY, fontSize: 12.5, fontWeight: '700', letterSpacing: 0.3, fill: INK, stroke: halo(3.2), padding: 3 };
}
/** A province is lighter and a little fainter; an italic read worse than today's name (`names.mjs`). */
export const nameAlpha = (kind: 'city' | 'province', today: number): number => (hand.names === 'now' ? today : kind === 'province' ? 0.9 : 1);
export function nameShift(kind: 'city' | 'province'): number {
  if (hand.names === 'now') return 0;
  return kind === 'province' ? -3 : hand.names === 'A' ? -4 : -0.5;
}

// --- Counters ----------------------------------------------------------------------------------------

/** EB Garamond has smaller figures than the system font: this much larger it stands as high. */
const RATIO = 1.16;
export function counter<T extends TextStyleOptions>(today: T): T {
  if (hand.counters === 'now') return today;
  const px = Number(today.fontSize) * RATIO;
  return { ...today, fontFamily: TEXT, fontSize: px, fontWeight: '700', fill: INK, stroke: hand.counters === 'A' ? halo(3) : undefined, padding: 2 };
}
/** The number of a badge keeps the colour of its chevron, on a halo in both versions. */
export function badgeNumber<T extends TextStyleOptions>(today: T): T {
  return hand.counters === 'now' ? today : { ...today, fontFamily: TEXT, fontSize: Number(today.fontSize) * RATIO, fontWeight: '700', padding: 2 };
}
/** Version B: a counter lies on the near-black plate the numbers of the places have. */
export function plated<T extends Text>(text: T): T {
  if (hand.counters !== 'B') return text;
  const g = new Graphics();
  text.on('added', (parent: Container) => {
    if (g.parent !== parent) parent.addChildAt(g, parent.getChildIndex(text));
  });
  text.on('destroyed', () => {
    if (!g.destroyed) g.destroy();
  });
  let key = '';
  text.onRender = () => {
    if (g.destroyed) return;
    g.visible = text.visible && text.text !== '';
    g.alpha = text.alpha;
    g.position.copyFrom(text.position);
    g.scale.copyFrom(text.scale);
    const next = `${text.text}|${String(text.anchor.x)}|${String(text.anchor.y)}`;
    if (next === key) return;
    key = next;
    const h = Number(text.style.fontSize);
    const w = text.width / text.scale.x;
    const mid = (0.5 - text.anchor.y) * (text.height / text.scale.y);
    g.clear()
      .roundRect(-w * text.anchor.x - 3, mid - h * 0.46, w + 6, h * 0.92, 3)
      .fill({ color: DARK_PLATE, alpha: 0.9 });
  };
  return text;
}

// --- Travel time and bonus ---------------------------------------------------------------------------

export function timeStyle<T extends TextStyleOptions>(today: T, size: number, onPlate: boolean): T {
  if (hand.time === 'now') return today;
  return { ...today, fontFamily: TEXT, fontSize: size, fontWeight: '700', fill: INK, stroke: onPlate || hand.time === 'B' ? undefined : halo(3.2), padding: 2 };
}

/** The hourglass of the seal of a group order (`GroupOrderView`), full: nothing runs before the order. */
export function hourglass(g: Graphics, x: number, y: number, size: number, own: number): void {
  const k = size / 16;
  const P = (a: number, b: number): [number, number] => [x + a * k, y + b * k];
  const top = [...P(-5, -7), ...P(5, -7), ...P(0, 0)];
  const bottom = [...P(0, 0), ...P(5, 7), ...P(-5, 7)];
  g.poly(bottom).fill(DARK_PLATE);
  g.poly(top).fill(own);
  for (const half of [top, bottom]) g.poly(half).stroke({ width: 1.2 * k, color: INK, join: 'round' });
  g.moveTo(...P(-6.5, -7.6)).lineTo(...P(6.5, -7.6)).moveTo(...P(-6.5, 7.6)).lineTo(...P(6.5, 7.6)).stroke({ width: 1.8 * k, color: INK });
}

export function timeDisc(g: Graphics, own: number): void {
  if (hand.time !== 'A') return;
  g.circle(0, 0, 18.6).fill(CASING);
  g.circle(0, 0, 17).fill({ color: DARK_PLATE, alpha: 0.94 });
  g.circle(0, 0, 16.5).stroke({ width: 1, color: INK, alpha: 0.75 });
  hourglass(g, 0, 0, 20, own);
}
/** Version B: hourglass and seconds on one plate, its middle on the spot of the disc. */
export function timePlate(g: Graphics, text: Text, own: number): void {
  if (hand.time !== 'B') return;
  const w = 8 + 13 + 6 + text.width + 8;
  g.clear().roundRect(-w / 2, -12, w, 24, 3).fill({ color: DARK_PLATE, alpha: 0.94 });
  hourglass(g, -w / 2 + 8 + 6.5, 0, 15, own);
  text.anchor.set(0, 0.5);
  text.position.set(-w / 2 + 27, 0);
}
export function bonusPlate(g: Graphics, text: Text, value: string): void {
  text.text = value;
  const d = chevronHalfWidth(12);
  const w = 8 * 2 + 2 * d + 5 + text.width;
  g.clear();
  if (hand.time === 'A')
    g.rect(-w / 2 - 1.6, -13.6, w + 3.2, 27.2).fill(CASING).rect(-w / 2, -12, w, 24).fill({ color: DARK_PLATE, alpha: 0.94 })
      .rect(-w / 2 + 0.5, -11.5, w - 1, 23).stroke({ width: 1, color: INK, alpha: 0.75 });
  else g.roundRect(-w / 2, -12, w, 24, 3).fill({ color: DARK_PLATE, alpha: 0.94 });
  drawBonusChevron(g, -w / 2 + 8 + d, 0, 12);
  text.position.set(-w / 2 + 8 + 2 * d + 5, 0);
}

// --- Terrain mode --------------------------------------------------------------------------------------

/** The ground of the terrain mode: A muted stone under ink marks, B the same marks over the baked map. */
export const GROUND = {
  water: 0x12191d,
  shore: 0x0c0b09,
  plains: 0x57543a,
  forest: 0x24352b,
  mountains: 0x3d3933,
} as const;
export function patternGround(map: MapFile, cells: readonly (readonly Point[])[], convex: boolean): Graphics {
  const g = new Graphics({ label: 'pattern-ground' });
  const { width, height } = map.meta;
  const baked = hand.terrain === 'B';
  g.rect(0, 0, width, height).fill(baked ? { color: CASING, alpha: 0.42 } : convex ? GROUND.shore : GROUND.water);
  if (!baked && !convex) {
    // Water: long fine rules, as the sea of an engraved map.
    for (let y = 4; y < height; y += 8) g.moveTo(0, y).lineTo(width, y);
    g.stroke({ width: 0.8, color: INK, alpha: 0.1 });
  }
  map.nodes.forEach((node, i) => {
    const cell = cells[i];
    if (cell === undefined || cell.length === 0) return;
    if (!baked) g.poly([...cell]).fill(GROUND[node.terrain]).stroke({ width: 1, color: GROUND.shore, alpha: 0.7 });
    const marks = patternMarks(cell, node.terrain, convex);
    for (const at of marks.dots) g.circle(at.x, at.y, 1.15);
    if (marks.dots.length > 0) g.fill({ color: INK, alpha: baked ? 0.5 : 0.42 });
    // A fir: a trunk and two pairs of falling branches.
    for (const { x, y } of marks.firs) {
      g.moveTo(x, y - 5).lineTo(x, y + 4);
      g.moveTo(x - 2.4, y - 0.6).lineTo(x, y - 4).lineTo(x + 2.4, y - 0.6);
      g.moveTo(x - 3.6, y + 3).lineTo(x, y - 0.8).lineTo(x + 3.6, y + 3);
    }
    if (marks.firs.length > 0) g.stroke({ color: INK, alpha: baked ? 0.55 : 0.46, width: 0.9 });
    for (const [p, q] of marks.hatches) g.moveTo(p.x, p.y).lineTo(q.x, q.y);
    if (marks.hatches.length > 0) g.stroke({ color: INK, alpha: baked ? 0.42 : 0.34, width: 0.9 });
  });
  return g;
}
