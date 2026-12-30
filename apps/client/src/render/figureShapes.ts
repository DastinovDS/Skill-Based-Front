/** The brushes of an enemy figure on a road (#1207, ui-style 99): its pointer, its plate, the sign of its entry. */
import type { Graphics, Text } from 'pixi.js';
import type { Point } from './camera.ts';
import { FIGURE, headCorners, plateWidth, type EntryMarks } from './figureLayout.ts';
import { dashSegments } from './layout.ts';
import { CASING, DARK_PLATE, INK } from './style.ts';

/** Three dashes on the length of the cut, both of its ends marked. */
const MEMORY_DASH = { dash: 6, gap: 2 } as const;

/** The barbed head of the game's arrows, along +x from its notch, in CSS px. */
export function drawHead(g: Graphics, length: number, color: number): void {
  const points = headCorners(length);
  g.clear()
    .poly(points)
    .stroke({ width: 4.2, color: CASING, join: 'miter' })
    .poly(points)
    .fill(color)
    .stroke({ width: 1, color: INK, join: 'miter' });
}

/** The plate round `text`: the number of charges and the lozenge of one. Returns its width. */
export function drawPlate(g: Graphics, text: Text, color: number): number {
  const { height, pad, lozenge: r } = FIGURE.plate;
  const width = plateWidth(text.width);
  text.anchor.set(0, 0.5);
  text.position.set(-width / 2 + pad, 0);
  const x = width / 2 - pad - r;
  g.clear()
    .roundRect(-width / 2, -height / 2, width, height, 3)
    .fill({ color: DARK_PLATE, alpha: 0.92 })
    .poly([x, -r, x + r, 0, x, r, x - r, 0])
    .fill(color)
    .stroke({ width: 0.9, color: INK, join: 'miter' });
  return width;
}

/** A stroke of the entry and of the tick of a memory keeps its width on the screen from far out and does not grow close up. */
export const entryScale = (zoom: number): number =>
  zoom > 0 && zoom < 0.8 ? 0.8 / zoom : zoom > 2 ? 2 / zoom : 1;

/**
 * A figure came out of the fog at `at`, into the half `inward`: one fine ring, a cut across the road and
 * behind it, on the side of the fog, a small barbed head, hollow: a trace of what happened, no pointer.
 */
export function drawEntry(
  g: Graphics,
  at: Point,
  inward: Point,
  { ring, tick }: EntryMarks,
  color: number,
  zoom: number,
): void {
  const k = entryScale(zoom);
  if (ring !== null) {
    const r = ring.radius * k;
    g.circle(at.x, at.y, r).stroke({ width: 3 * k, color: CASING, alpha: ring.alpha * 0.9 });
    g.circle(at.x, at.y, r).stroke({ width: 1.2 * k, color, alpha: ring.alpha });
  }
  if (tick === null) return;
  const { alpha } = tick;
  const p = (along: number, side: number): [number, number] => [
    at.x + (inward.x * along - inward.y * side) * k,
    at.y + (inward.y * along + inward.x * side) * k,
  ];
  const half = FIGURE.entry.tickHalf;
  for (const [width, tone] of [
    [3.8, CASING],
    [1.5, color],
  ] as const) {
    g.moveTo(...p(0, -half))
      .lineTo(...p(0, half))
      .stroke({ width: width * k, color: tone, alpha, cap: 'butt' });
  }
  const barb = [...p(-3.4, 0), ...p(-11.4, 4.2), ...p(-9, 0), ...p(-11.4, -4.2)];
  g.poly(barb)
    .stroke({ width: 3.2 * k, color: CASING, alpha, join: 'miter' })
    .poly(barb)
    .fill({ color: DARK_PLATE, alpha })
    .stroke({ width: k, color, alpha: alpha * 0.8, join: 'miter' });
}

/**
 * The tick of a memory at the border point `at` of a road going along `along` (a unit vector): the cut
 * of `drawEntry`, broken into dashes because the place is not seen now.
 */
export function drawMemoryTick(
  g: Graphics,
  at: Point,
  along: Point,
  color: number,
  alpha: number,
  zoom: number,
): void {
  const k = entryScale(zoom);
  const half = FIGURE.entry.tickHalf * k;
  const dashes = dashSegments(
    { x: at.x + along.y * half, y: at.y - along.x * half },
    { x: at.x - along.y * half, y: at.y + along.x * half },
    MEMORY_DASH.dash * k,
    MEMORY_DASH.gap * k,
  );
  for (const [width, tone] of [
    [3.8, CASING],
    [1.5, color],
  ] as const) {
    for (const [from, to] of dashes) g.moveTo(from.x, from.y).lineTo(to.x, to.y);
    g.stroke({ width: width * k, color: tone, alpha, cap: 'butt' });
  }
}
