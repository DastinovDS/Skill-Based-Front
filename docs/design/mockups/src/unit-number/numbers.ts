/** The baked numbers of the mockup, css px round their middle, one texture per text, size and kind. */
import { Graphics, Text } from 'pixi.js';
import type { BakeSpec, BakeTools } from '@client/render/bake.ts';
import { figureWidth } from '@client/render/placeLayout.ts';
import { CUT, FIGURE, INK } from '@client/render/style.ts';
import { FONT } from '@client/theme/tokens.ts';

const DENSITY = 2;
/** The sizes are a step apart up to where today's number takes over; past it the helmet's own scale does. */
export const sizeStep = (px: number): number => Math.min(40, Math.round(px * 2) / 2);

function text(tools: BakeTools, label: string, px: number, color: number, halo: number, weight: '600' | '700' | '800'): Text {
  return new Text({
    text: label,
    style: {
      fontFamily: FONT.text,
      fontSize: px,
      fontWeight: weight,
      fill: color,
      ...(halo > 0 ? { stroke: { color: CUT, width: halo, join: 'round' as const } } : {}),
    },
    anchor: 0.5,
    resolution: tools.textResolution(DENSITY),
  });
}

/** A number in ink on its dark halo (`dark`: cut dark, without one). Its box is even above and below its middle. */
export function numberSpec(label: string, px: number, dark: boolean, weight: '600' | '700' | '800'): BakeSpec {
  const halo = dark ? 0 : Math.max(3, px * 0.22);
  const w = Math.ceil(figureWidth(label, px) / 2 + halo / 2) + 2;
  const h = Math.ceil(px * 0.36 + halo / 2) + 2;
  return {
    key: `un:${label}:${String(px)}:${dark ? 'd' : 'i'}:${weight}`,
    box: { x: -w, y: -h, width: 2 * w, height: 2 * h },
    density: DENSITY,
    draw(into, tools) {
      const t = text(tools, label, px, dark ? CUT : INK, halo, weight);
      // The digits of EB Garamond stand a little under the middle of their line.
      t.y = -px * 0.03;
      into.addChild(t);
    },
  };
}

/** The plate of a count: the plate of the figure of a place ("5/8"). */
export function plateSpec(label: string, px: number): BakeSpec {
  const half = figureWidth(label, px) / 2 + FIGURE.pad;
  return {
    key: `un-plate:${label}:${String(px)}`,
    box: { x: -half - 1, y: -px / 2 - 1, width: 2 * half + 2, height: px + 2 },
    density: DENSITY,
    draw(into, tools) {
      into.addChild(new Graphics()).roundRect(-half, -px / 2, 2 * half, px, FIGURE.radius).fill({ color: CUT, alpha: 0.92 });
      into.addChild(text(tools, label, px, INK, 0, '700'));
    },
  };
}

export const TAB = { h: 17, pad: 4.5, line: 1.4, casing: 1.6 } as const;
export const tabWidth = (label: string, px: number): number => figureWidth(label, px) + 2 * TAB.pad;

/**
 * A tab that stands out of the edge: its inner side (x = 0) is open and lies on the line of the edge, its
 * border is that line going round it. `dir` -1: to the left.
 */
export function tabSpec(label: string, px: number, dir: 1 | -1): BakeSpec {
  const w = tabWidth(label, px);
  const h = TAB.h / 2;
  const out = TAB.casing + TAB.line;
  return {
    key: `un-tab:${label}:${String(px)}:${String(dir)}`,
    box: { x: dir > 0 ? -2 : -w - out - 1, y: -h - out - 1, width: w + out + 3, height: 2 * (h + out + 1) },
    density: DENSITY,
    draw(into, tools) {
      const path = (g: Graphics): Graphics =>
        g.moveTo(0, -h).lineTo(dir * (w - 5), -h).quadraticCurveTo(dir * w, -h, dir * w, -h + 5).lineTo(dir * w, h - 5).quadraticCurveTo(dir * w, h, dir * (w - 5), h).lineTo(0, h);
      path(into.addChild(new Graphics())).stroke({ width: TAB.line + 2 * TAB.casing, color: CUT, alpha: 0.9 });
      path(into.addChild(new Graphics())).fill({ color: CUT, alpha: 0.96 });
      path(into.addChild(new Graphics())).stroke({ width: TAB.line, color: INK });
      const t = text(tools, label, px, INK, 0, '700');
      t.position.set((dir * w) / 2 - dir * 0.6, 0);
      into.addChild(t);
    },
  };
}
