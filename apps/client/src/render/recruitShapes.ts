/**
 * The baked shapes of the recruit stack (#1084, ui-style 87), CSS px, for the screen cache of `bake.ts`: the
 * own helmet in the parts a unit is made of, with the line widths of `helmetLines`. The lines are white and
 * the grounds dark: a sprite is tinted to the colour of its player, to the white of the part under way or to
 * amber, so a colour costs no texture. Baked at whole sizes and scaled to the size between.
 */
import type { BakeSpec } from './bake.ts';
import { hatchAcross } from './hatch.ts';
import { CHIP_HELMET_WIDTH } from './helmetInk.ts';
import { cpShortSpec, flat, graphics } from './pieceShapes.ts';
import { BUILDING, CASING, DARK_PLATE, HELMET_ENGRAVED, INK, RECRUIT, WARN } from './style.ts';
import { dashLoop, helmet, helmetExtent, helmetLines, type Point } from '../units/helmet.ts';

const WHITE = 0xffffff;
/** The dots and the thin rules stand between two pixels most of the time. */
const DENSITY = 2;

export const bakedSize = (w: number): number => Math.max(8, Math.round(w));

export type HelmetLine = 'rim' | 'band' | 'strap';

/** Points of a line of the own helmet `w` wide. */
function lineOf(line: HelmetLine, w: number): readonly Point[] {
  const h = helmet('own', w);
  if (line === 'band') return h.band ?? [];
  if (line === 'strap') return h.strap;
  const first = h.dome[0];
  return first === undefined ? [] : [...h.dome, first];
}

/** How wide a line is, and how wide the dark casing under it. */
function widths(line: HelmetLine, w: number): { ink: number; casing: number } {
  const l = helmetLines(w);
  if (line === 'band') return { ink: l.band, casing: l.casing * 0.85 };
  return { ink: line === 'strap' ? l.strap : l.edge, casing: l.casing * 0.8 };
}

function boxOf(w: number): BakeSpec['box'] {
  const e = helmetExtent(helmet('own', w));
  return {
    x: e.left - 1,
    y: e.top - 1,
    width: e.right - e.left + 2,
    height: e.bottom - e.top + 2,
  };
}

/** The strap turns about its upper end. */
export function hingeOf(w: number): Point {
  return helmet('own', w).strap[0] ?? { x: 0, y: 0 };
}

/** The middle of the lower edge of the dome, for the lining that stands on it. */
export function footOf(w: number): Point {
  const p = helmet('own', w).dome[0] ?? { x: 0, y: 0 };
  return { x: p.x + 0.37 * w, y: p.y };
}

/** One line of a helmet: `ink`, white to be tinted, or the dark `casing` under it. */
export function lineSpec(line: HelmetLine, w: number, part: 'ink' | 'casing'): BakeSpec {
  return {
    key: `recruit:${line}:${part}:${w.toFixed(1)}`,
    box: boxOf(w),
    density: DENSITY,
    draw(into, tools) {
      const g = graphics(into);
      lineOf(line, w).forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      const width = widths(line, w)[part];
      g.stroke({
        width: part === 'ink' ? tools.hair(width) : width,
        color: part === 'ink' ? WHITE : CASING,
        cap: 'round',
        join: 'round',
      });
    },
  };
}

/** The dark ground under a helmet: of one not begun (`blank`), or of a whole one. */
export function groundSpec(w: number, blank: boolean): BakeSpec {
  return {
    key: `recruit:ground:${blank ? 'blank' : 'whole'}:${String(w)}`,
    box: boxOf(w),
    density: DENSITY,
    draw(into) {
      const casing = graphics(into);
      for (const line of ['band', 'strap', 'rim'] as const) {
        lineOf(line, w).forEach((p, i) =>
          i === 0 ? casing.moveTo(p.x, p.y) : casing.lineTo(p.x, p.y),
        );
        casing.stroke({
          width: helmetLines(w).casing,
          color: CASING,
          alpha: blank ? RECRUIT.blank.casing : 1,
          cap: 'round',
          join: 'round',
        });
      }
      graphics(into)
        .poly(flat(helmet('own', w).dome))
        .fill(blank ? RECRUIT.blank.inside : DARK_PLATE);
    },
  };
}

/** The dotted outline of a helmet not begun, white; the dots close evenly round the dome. */
export function dotsSpec(w: number): BakeSpec {
  return {
    key: `recruit:dots:${String(w)}`,
    box: boxOf(w),
    density: DENSITY,
    draw(into, tools) {
      const g = graphics(into);
      const { dome } = helmet('own', w);
      const rim = lineOf('rim', w);
      const round = rim.reduce((sum, p, i) => {
        const q = rim[i - 1];
        return q === undefined ? sum : sum + Math.hypot(p.x - q.x, p.y - q.y);
      }, 0);
      const { dash, space, width } = RECRUIT.dots;
      const n = Math.round(round / (dash + space));
      const step = round / n;
      const dot = (step * dash) / (dash + space);
      for (const piece of dashLoop(dome, dot, step - dot).slice(0, n))
        piece.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
      g.stroke({ width: tools.hair(width), color: WHITE, cap: 'butt', join: 'round' });
    },
  };
}

/**
 * The inside of a unit without a charge (Soft, #1077, ui-style 86), white: its `ground` and the `rules` on
 * it, two sprites since each has its own share of the colour.
 */
export function insideSpec(w: number, part: 'ground' | 'rules'): BakeSpec {
  return {
    key: `recruit:inside:${part}:${w.toFixed(1)}`,
    box: boxOf(w),
    density: DENSITY,
    draw(into, tools) {
      const g = graphics(into);
      const { dome } = helmet('own', w);
      if (part === 'ground') {
        g.poly(flat(dome)).fill(WHITE);
        return;
      }
      const { pitch, width } = HELMET_ENGRAVED.spent;
      // As the helmets of a line-up: a bigger one has its rules a little further apart, not more of them.
      const k = Math.max(1, w / CHIP_HELMET_WIDTH) ** 0.5;
      for (const [a, b] of hatchAcross(dome, 0, pitch * k)) g.moveTo(a.x, a.y).lineTo(b.x, b.y);
      g.stroke({ width: tools.hair(width * k), color: WHITE });
    },
  };
}

/** The striped barrier before a full city, lying across; its length goes with the helmet `w` wide. */
export function barrierSpec(w: number): BakeSpec {
  const { width, casing, share } = RECRUIT.full.bar;
  const [half, h] = [w * share, width / 2];
  return {
    key: `recruit:barrier:${String(w)}`,
    box: {
      x: -half - casing - 1,
      y: -h - casing - 1,
      width: 2 * (half + casing + 1),
      height: 2 * (h + casing + 1),
    },
    density: DENSITY,
    draw(into) {
      const g = graphics(into);
      g.rect(-half - casing, -h - casing, 2 * (half + casing), 2 * (h + casing)).fill(CASING);
      g.rect(-half, -h, 2 * half, 2 * h).fill(WARN);
      for (let u = -half + 4; u < half - 3; u += 7)
        g.poly([u + 2, -h, u + 5, -h, u + 3, h, u, h]).fill(CASING);
    },
  };
}

/** Two strokes: nothing is made while the city fights. */
export function barsSpec(): BakeSpec {
  const { apart, half, width, casing } = RECRUIT.fight.bars;
  const x = apart + casing / 2 + 1;
  const y = half + casing / 2 + 1;
  return {
    key: 'recruit:bars',
    box: { x: -x, y: -y, width: 2 * x, height: 2 * y },
    density: DENSITY,
    draw(into) {
      const g = graphics(into);
      for (const [w, color, cap] of [
        [casing, CASING, 'round'],
        [width, INK, 'butt'],
      ] as const) {
        for (const d of [-apart, apart]) g.moveTo(d, -half).lineTo(d, half);
        g.stroke({ width: w, color, cap });
      }
    },
  };
}

/** The walk to the rally point the CP do not pay now (#930). */
export const shortSpec = (): BakeSpec => cpShortSpec(RECRUIT.short.size);

/** The lit door of a barracks at work, on its icon (`buildingSpec`). */
export function doorSpec(): BakeSpec {
  const k = BUILDING.size / BUILDING.box;
  const { color, alpha, glow } = RECRUIT.door;
  const reach = 8 * k;
  return {
    key: 'recruit:door',
    box: { x: -reach, y: 6 * k - reach, width: 2 * reach, height: 2 * reach },
    density: DENSITY,
    draw(into) {
      const g = graphics(into);
      g.scale.set(k);
      for (const [r, share] of glow) g.circle(0, 6, r).fill({ color, alpha: share * alpha });
      g.rect(-3, 3, 6, 6).fill({ color, alpha });
    },
  };
}
