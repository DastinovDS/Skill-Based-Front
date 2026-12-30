/**
 * The number of units in a helmet (#1156, B "Two inks", ui-style 97): how large it is on the screen and
 * its baked texture. It is measured in CSS px, so the textures are those of the screen cache.
 */
import { Text } from 'pixi.js';
import type { BakeSpec } from './bake.ts';
import { pieceFamily } from './pieceFont.ts';
import { figureWidth } from './placeLayout.ts';
import { CUT, HELMET_ENGRAVED, INK, UNIT_NUMBER } from './style.ts';

/** Ink on its dark halo, or cut dark into a full charge. */
export type NumberInk = 'ink' | 'cut';

const DENSITY = 2;
/** A texture may be drawn this much larger than it was baked before the next size is taken. */
const STRETCH = 1.04;

/** `a` far above `b` is `a`, far below it `b`, and between them there is no corner: a zoom has no jump. */
export const over = (a: number, b: number): number => (a ** 9 + b ** 9) ** (1 / 9);

/** The font of a count in the dome, CSS px; `s`: CSS px of a unit of the helmet. */
export const countPx = (s: number): number =>
  over(HELMET_ENGRAVED.font * s, UNIT_NUMBER.least.count);

/** The font of a range in the dome of a helmet `width` CSS px wide: as large as it has room for. */
export function rangePx(text: string, s: number, width: number): number {
  const { size, wide } = UNIT_NUMBER.range;
  const least = UNIT_NUMBER.least.range;
  const room = (least * width * wide) / figureWidth(text, least);
  return Math.min(over(HELMET_ENGRAVED.font * s * size, least), room);
}

/** The scale of the "?" in the dome. */
export function questionScale(s: number): number {
  const px = HELMET_ENGRAVED.question * s;
  return over(px, UNIT_NUMBER.least.question) / px;
}

/** How much larger a helmet `width` CSS px wide is drawn so that it is not under `least` (`HELMET_LEAST`). */
export function helmetGrow(width: number, least: number): number {
  return width <= 0 ? 1 : Math.max(1, least / width);
}

/** The size a font of `px` is baked at: a few sizes, so a zoom makes a new texture only between two of them. */
export function bakedFont(px: number): number {
  const { baked } = UNIT_NUMBER;
  return baked.find((size) => size * STRETCH >= px) ?? baked[baked.length - 1] ?? px;
}

/** The number `text` at the font size `px` (`bakedFont`), its origin the middle. */
export function numberSpec(text: string, px: number, ink: NumberInk): BakeSpec {
  const halo = ink === 'cut' ? 0 : Math.max(UNIT_NUMBER.haloLeast, px * UNIT_NUMBER.halo);
  const w = Math.ceil(figureWidth(text, px) / 2 + halo / 2) + 2;
  const h = Math.ceil(px * 0.36 + halo / 2) + 2;
  return {
    key: `number:${text}:${String(px)}:${ink}:${pieceFamily().slice(0, 3)}`,
    box: { x: -w, y: -h, width: 2 * w, height: 2 * h },
    density: DENSITY,
    draw(into, tools) {
      const label = new Text({
        text,
        style: {
          fontFamily: pieceFamily(),
          fontSize: px,
          fontWeight: UNIT_NUMBER.weight[ink],
          fill: ink === 'cut' ? CUT : INK,
          ...(halo > 0 ? { stroke: { color: CUT, width: halo, join: 'round' as const } } : {}),
        },
        anchor: 0.5,
        resolution: tools.textResolution(DENSITY),
      });
      label.y = -px * UNIT_NUMBER.lift;
      into.addChild(label);
    },
  };
}
