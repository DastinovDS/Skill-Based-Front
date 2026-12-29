/**
 * The baked shapes of a place without the capacity ring (ui-style 93, #1107): its edge, the figure of
 * its room, its store, the laurel of the victory points, the star of a capital and the shield of the
 * ground. All in CSS px (the screen cache of `bake.ts`). A sign that grows with the zoom is baked at
 * sizes `SIZE_STEP` apart and scaled to the size between, so its keys stay bounded.
 *
 * What runs as a clock (the last unit too many, the next charge of a hungry place) is drawn live by
 * `drawSurplus` and `drawHunger`, once a snapshot and only at such a place.
 */
import { Container, Graphics, Text } from 'pixi.js';
import type { BakeSpec, BakeTools } from './bake.ts';
import {
  edgeLines,
  edgeRadius,
  figureText,
  figureWidth,
  plateWidth,
  storeRow,
  surplusBlocks,
  type PlaceLook,
  type PlaceSide,
  type Surplus,
} from './placeLayout.ts';
import type { Point } from './camera.ts';
import { pieceFamily } from './pieceFont.ts';
import {
  BADGE_DOWN,
  BADGE_UP,
  CUT,
  DARK_PLATE,
  FIGURE,
  INK,
  NEUTRAL_STROKE,
  PLACE_EDGE,
  SIGN,
  STORE,
  VP,
  WARN,
} from './style.ts';

/** The step between two baked sizes of a sign, CSS px. */
const SIZE_STEP = 0.5;

/** The baked size nearest to `size`. */
export function bakedSize(size: number): number {
  return Math.max(SIZE_STEP, Math.round(size / SIZE_STEP) * SIZE_STEP);
}

/** The baked zoom nearest to `zoom`, a quarter of an octave apart: an edge is its circle, not a size. */
export function bakedZoom(zoom: number): number {
  return 2 ** (Math.round(Math.log2(Math.max(1e-3, zoom)) * 4) / 4);
}

const graphics = (into: Container): Graphics => into.addChild(new Graphics());

const square = (reach: number): BakeSpec['box'] => ({
  x: -reach,
  y: -reach,
  width: 2 * reach,
  height: 2 * reach,
});

const lozenge = (g: Graphics, x: number, y: number, h: number): Graphics =>
  g.poly([x, y - h, x + h, y, x, y + h, x - h, y]);

/** The texture pixels per pixel of the screen of a sign with a text (`BakeSpec.density`). */
const TEXT_DENSITY = 2;

/** The text of a sign, its middle at (`x`, `y`); the font is EB Garamond as soon as it is there. */
function write(
  into: Container,
  tools: BakeTools,
  text: string,
  size: number,
  color: number,
  y = 0,
): void {
  const label = new Text({
    text,
    style: { fontFamily: pieceFamily(), fontSize: size, fontWeight: '700', fill: color },
    anchor: 0.5,
    resolution: tools.textResolution(TEXT_DENSITY),
  });
  label.position.set(0, y);
  into.addChild(label);
}

/** Part of the key of every sign with a text: it is baked anew once the font is loaded. */
const font = (): string => pieceFamily().slice(0, 3);

/** The edge of a place at the baked zoom `at`, on its dark ground from the body of the place. */
export function edgeSpec(look: Pick<PlaceLook, 'kind' | 'side' | 'radius'>, at: number): BakeSpec {
  const { lines, outer } = edgeLines(look, at);
  const rank = look.kind === 'province' ? 'province' : 'city';
  return {
    key: `edge:${rank}:${look.side}:${String(look.radius)}:${at.toFixed(3)}`,
    box: square(Math.ceil(outer) + 1),
    draw(into) {
      const g = graphics(into);
      const inner = look.radius * at + 1;
      g.circle(0, 0, (inner + outer) / 2).stroke({
        width: Math.max(1, outer - inner),
        color: CUT,
        alpha: PLACE_EDGE.casingAlpha,
      });
      const color = look.side === 'nobody' ? NEUTRAL_STROKE : INK;
      for (const { r, width } of lines) g.circle(0, 0, r).stroke({ width, color });
    },
  };
}

/** The scale of an edge baked at the zoom `at` on a map at `zoom`. */
export const edgeScale = (radius: number, zoom: number, at: number): number =>
  edgeRadius(radius, zoom) / edgeRadius(radius, at);

/** The colour of the figure: amber over the capacity, else as the edge of the place. */
export function figureColor(side: PlaceSide, over: boolean): number {
  return over ? WARN : side === 'nobody' ? NEUTRAL_STROKE : INK;
}

/** The figure `text` on its dark plate, its origin the middle. */
export function figureSpec(text: string, color: number): BakeSpec {
  const half = figureWidth(text, FIGURE.size) / 2 + FIGURE.pad;
  return {
    key: `figure:${text}:${String(color)}:${font()}`,
    box: { x: -half - 1, y: -FIGURE.size / 2 - 1, width: 2 * half + 2, height: FIGURE.size + 2 },
    density: TEXT_DENSITY,
    draw(into, tools) {
      graphics(into)
        .roundRect(-half, -FIGURE.size / 2, 2 * half, FIGURE.size, FIGURE.radius)
        .fill({ color: CUT, alpha: FIGURE.alpha });
      write(into, tools, text, FIGURE.size, color);
    },
  };
}

/** What a store shows: its charges, and which place is amber. */
export interface StoreMarks {
  readonly room: number;
  readonly stock: number;
  readonly color: number;
  /** The first empty place asks for a charge. */
  readonly short: boolean;
  /** The charge that goes next is an open amber place: its rest is drawn over it (`drawHunger`). */
  readonly hungry: boolean;
}

/** The store as a row of charges `h` px from the middle to a corner; its origin is the middle of the row. */
export function storeSpec(m: StoreMarks, h: number): BakeSpec {
  const xs = storeRow(m.room, h);
  const last = xs[xs.length - 1] ?? 0;
  const reach = h + STORE.casing;
  const goes = m.hungry ? m.stock - 1 : -1;
  return {
    key: `store:${String(m.room)}:${String(m.stock)}:${String(m.color)}:${m.short ? 's' : ''}${m.hungry ? 'h' : ''}:${String(h)}`,
    box: {
      x: -last - reach - 1,
      y: -reach - 1,
      width: 2 * (last + reach + 1),
      height: 2 * reach + 2,
    },
    draw(into) {
      const g = graphics(into);
      // One dark ground for the whole row: its places read as one thing.
      g.poly([
        -last - reach,
        0,
        -last,
        -reach,
        last,
        -reach,
        last + reach,
        0,
        last,
        reach,
        -last,
        reach,
      ]);
      g.fill({ color: CUT, alpha: PLACE_EDGE.casingAlpha });
      xs.forEach((x, j) => {
        if (j === goes) {
          lozenge(g, x, 0, h + STORE.hungry.grow)
            .fill(DARK_PLATE)
            .stroke({ width: STORE.hungry.line, color: WARN, join: 'miter' });
        } else if (j < m.stock) {
          lozenge(g, x, 0, h + STORE.charge).fill(m.color);
        } else if (j === 0 && m.short) {
          lozenge(g, x, 0, h + STORE.short.grow)
            .fill(DARK_PLATE)
            .stroke({ width: STORE.short.line, color: WARN, join: 'miter' });
          const w = Math.max(1.6, h * 0.3);
          g.rect(x - w / 2, -h * 0.56, w, h * 0.64)
            .rect(x - w / 2, h * 0.3, w, w)
            .fill(WARN);
        } else {
          lozenge(g, x, 0, h - STORE.empty.inset)
            .fill(DARK_PLATE)
            .stroke({ width: STORE.empty.line, color: INK, join: 'miter' });
        }
      });
    },
  };
}

/** The victory points of a city: their number in a laurel of radius `R`. */
export function laurelSpec(vp: number, R: number): BakeSpec {
  return {
    key: `laurel:${String(vp)}:${String(R)}:${font()}`,
    box: square(Math.ceil(R * 1.3) + 1),
    density: TEXT_DENSITY,
    draw(into, tools) {
      const g = graphics(into);
      g.circle(0, 0, R + 0.6).fill({ color: CUT, alpha: 0.94 });
      for (const side of [-1, 1]) {
        // A twig from the tie at the foot up to the open top, four leaves along it with their tips outside.
        const at = (a: number, q: number): [number, number] => [
          side * q * Math.sin(a),
          q * Math.cos(a),
        ];
        const leaves = [0.3, 0.92, 1.54, 2.16].map((a) => {
          const [bx, by] = at(a, R * 0.7);
          const [tx, ty] = at(a + 0.52, R * 1.16);
          const [mx, my] = [bx + (tx - bx) * 0.42, by + (ty - by) * 0.42];
          const [nx, ny] = [-(ty - by) * 0.27, (tx - bx) * 0.27];
          return [bx, by, mx + nx, my + ny, tx, ty, mx - nx, my - ny];
        });
        for (const leaf of leaves) g.poly(leaf).stroke({ width: 1.8, color: CUT, join: 'round' });
        for (const leaf of leaves) g.poly(leaf).fill(VP);
      }
      g.rect(-R * 0.2, R * 0.68, R * 0.4, R * 0.3).fill(VP);
      write(into, tools, String(vp), R * 1.38, VP, -R * 0.04);
    },
  };
}

/** The star of a capital, `R` from its middle to a point. */
export function starSpec(side: PlaceSide, R: number): BakeSpec {
  const color = side === 'nobody' ? NEUTRAL_STROKE : INK;
  return {
    key: `star:${String(color)}:${String(R)}`,
    box: square(Math.ceil(R + 2.2) + 1),
    draw(into) {
      const g = graphics(into);
      g.star(0, 0, 5, R + 2.2, (R + 2.6) * 0.5, 0).fill({ color: CUT, alpha: 0.95 });
      g.star(0, 0, 5, R, R * 0.42, 0).fill(color);
    },
  };
}

/** The ground of a place: chevrons up (it helps the defender) or down in a shield half `h` px high. */
export function shieldSpec(ground: number, h: number): BakeSpec {
  const up = ground > 0 ? 1 : -1;
  const n = Math.min(SIGN.shield.max, Math.abs(ground));
  return {
    key: `shield:${String(up * n)}:${String(h)}`,
    box: square(Math.ceil(h * 1.24) + 1),
    draw(into) {
      const g = graphics(into);
      const w = h * 0.86;
      const path = (k: number): Graphics => {
        const [a, b] = [w * k, h * k];
        return g
          .moveTo(-a, -b * 0.86)
          .lineTo(a, -b * 0.86)
          .lineTo(a, b * 0.1)
          .quadraticCurveTo(a * 0.86, b * 0.68, 0, b)
          .quadraticCurveTo(-a * 0.86, b * 0.68, -a, b * 0.1)
          .closePath();
      };
      path(1.24).fill({ color: CUT, alpha: 0.92 });
      path(1).fill(DARK_PLATE).stroke({ width: 1.2, color: INK, join: 'round' });
      for (let i = 0; i < n; i++) {
        const y = -h * 0.06 + (i - (n - 1) / 2) * h * 0.52;
        g.moveTo(-w * 0.52, y + up * h * 0.2)
          .lineTo(0, y - up * h * 0.24)
          .lineTo(w * 0.52, y + up * h * 0.2);
      }
      g.stroke({
        width: h * 0.3,
        color: up > 0 ? BADGE_UP : BADGE_DOWN,
        cap: 'butt',
        join: 'miter',
      });
    },
  };
}

// --- The two clocks -------------------------------------------------------------------------------------

/** A piece of a ring as a closed shape. */
function sector(g: Graphics, r0: number, r1: number, a: number, b: number): Graphics {
  return g
    .moveTo(r1 * Math.cos(a), r1 * Math.sin(a))
    .arc(0, 0, r1, a, b)
    .lineTo(r0 * Math.cos(b), r0 * Math.sin(b))
    .arc(0, 0, r0, b, a, true)
    .closePath();
}

/** The amber blocks of the units over the capacity, outside the edge. */
export function drawSurplus(g: Graphics, look: PlaceLook, over: Surplus, zoom: number): void {
  const S = SIGN.surplus;
  const { r0, r1, from, to, blocks } = surplusBlocks(
    edgeLines(look, zoom).outer,
    over,
    zoom,
    plateWidth(figureText(look) ?? ''),
  );
  sector(g, r0 - S.casing, r1 + S.casing, from, to).fill({ color: CUT, alpha: S.casingAlpha });
  for (const b of blocks) {
    // The angles run from the foot up: the last block empties from its top down.
    const end = b.from + (b.to - b.from) * b.full;
    if (end > b.from + 1e-3) sector(g, r0, r1, b.from, end).fill(WARN);
    if (!b.rim) continue;
    const i = S.rim / 2;
    const t = Math.min(i / r0, (b.to - b.from) / 4);
    sector(g, r0 + i, r1 - i, b.from + t, b.to - t).stroke({ width: S.rim, color: WARN });
  }
}

/** The next charge of a hungry place at (`x`, `y`): what is left of it, from the bottom up. */
export function drawHunger(g: Graphics, x: number, y: number, h: number, left: number): void {
  const q = Math.min(1, Math.max(0, left));
  if (q <= 0.02) return;
  const cut = y + h - 2 * h * q;
  const side = h - Math.abs(cut - y);
  const body =
    cut <= y
      ? [x - side, cut, x + side, cut, x + h, y, x, y + h, x - h, y]
      : [x - side, cut, x + side, cut, x, y + h];
  g.poly(body).fill(WARN);
}

/** A torn link: the place is cut off from the capital. */
export function drawLink(g: Graphics, at: Point & { readonly size: number }): void {
  const { x, y, size: s } = at;
  const ring = (cx: number, cy: number, width: number, color: number): void => {
    const turn = -0.6;
    const points: number[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = (i / 24) * 2 * Math.PI;
      const u = Math.abs(Math.cos(t)) ** 0.6 * Math.sign(Math.cos(t)) * s;
      const v = Math.sin(t) * s * 0.58;
      points.push(
        cx + u * Math.cos(turn) - v * Math.sin(turn),
        cy + u * Math.sin(turn) + v * Math.cos(turn),
      );
    }
    g.poly(points).stroke({ width, color, join: 'round' });
  };
  for (const [width, color] of [
    [4.6, CUT],
    [1.8, WARN],
  ] as const) {
    ring(x - s * 1.12, y + s * 0.78, width, color);
    ring(x + s * 1.12, y - s * 0.78, width, color);
  }
  g.moveTo(x - s * 0.55, y - s * 0.95).lineTo(x - s * 0.25, y - s * 0.4);
  g.moveTo(x + s * 0.55, y + s * 0.95).lineTo(x + s * 0.25, y + s * 0.4);
  g.stroke({ width: 1.5, color: WARN });
}
