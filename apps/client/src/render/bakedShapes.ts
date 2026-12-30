import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import type { BakeSpec } from './bake.ts';
import { circleBox, lighten, type Box } from './shading.ts';
import {
  ENEMY,
  YOU,
  NEUTRAL_STROKE,
  BADGE,
  BADGE_DOWN,
  BADGE_UP,
  BOUNCE,
  CASING,
  CITY_ENGRAVED,
  CUT,
  HELMET_ENGRAVED,
  INK,
  DARK_PLATE,
  PROVINCE_ENGRAVED,
  REWIND,
  RIBBON_ENGRAVED,
} from './style.ts';
import { bounceRadius, bounceShape, type BounceShape } from './bounceLayout.ts';
import { barbHead, pathLength, pointAlong } from './casedArrow.ts';
import { hatchAcross } from './hatch.ts';
import {
  CHIP_HELMET_WIDTH,
  FALLEN_LOOK,
  gear,
  inkChip,
  inkFallen,
  inkFallenRim,
  inkHelmetBack,
  inkHelmetLevel,
  polyline,
} from './helmetInk.ts';
import { helmet, helmetExtent, type Helmet, type HelmetKind } from '../units/helmet.ts';
import type { Point } from './camera.ts';
import {
  badgeBox,
  badgeCount,
  badgeFont,
  badgeLabel,
  badgeLabelWidth,
  chevronStrokes,
  type BadgeDir,
} from './badgeLayout.ts';

// The baked shapes of the map (BL1-1 "Restrained", ui-style 26.3, #347). Each function returns the
// `BakeSpec` of one look: the key says which, `draw` puts the shape into a scratch container (see
// `bake.ts`). Everything is drawn around the origin of the sprite; the box leaves room for the shadow.

const flat = (points: readonly Point[]): number[] => points.flatMap((p) => [p.x, p.y]);

const graphics = (into: Container): Graphics => into.addChild(new Graphics());

// --- Cities ----------------------------------------------------------------------------------------

export type CityKind = 'neutral' | 'you' | 'enemy';

/** A circle as a closed outline of `n` points (the hatch of a neutral city is cut to it). */
function circlePoints(radius: number, n = 48): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push({ x: radius * Math.cos(a), y: radius * Math.sin(a) });
  }
  return out;
}

/**
 * The body of a city (Engraved, #847; mockup `cityBody`): the disc on a dark cut, filled with the
 * owner's colour (own blue, the enemy red with two ink rings inside, so the side reads without the
 * hue; a neutral one hatched in its grey), an ink ring outside it and a faint cut inside an owned one.
 * `occupied`: units stand there, the disc is the dark plate the helmet stands on. The capital star
 * (dark, an ink edge) shows on an empty capital. `color`: the owner's colour (DEC-49), today's pair
 * by default.
 */
export function cityBodySpec(
  kind: CityKind,
  radius: number,
  capital: boolean,
  occupied = false,
  color: number = kindColor(kind),
): BakeSpec {
  const E = CITY_ENGRAVED;
  const reach = radius + E.cut.grow;
  const tint = kind === 'neutral' ? '' : String(color);
  return {
    key: `city:${kind}:${tint}:${String(radius)}:${capital ? 'c' : ''}:${occupied ? 'o' : ''}`,
    box: circleBox(reach + 1),
    draw(into, tools) {
      const g = graphics(into);
      g.circle(0, 0, reach).fill({ color: CUT, alpha: E.cut.alpha });
      if (occupied) {
        g.circle(0, 0, radius).fill(DARK_PLATE);
      } else if (kind === 'neutral') {
        const { pitch, width, alpha } = E.neutralHatch;
        for (const [a, b] of hatchAcross(circlePoints(radius), -Math.PI / 4, pitch))
          g.moveTo(a.x, a.y).lineTo(b.x, b.y);
        g.stroke({ width: tools.hair(width), color: NEUTRAL_STROKE, alpha });
      } else {
        g.circle(0, 0, radius).fill(color);
      }
      g.circle(0, 0, radius + E.rim.grow).stroke({
        width: tools.hair(E.rim.width),
        color: kind === 'neutral' ? NEUTRAL_STROKE : INK,
      });
      if (kind !== 'neutral') {
        g.circle(0, 0, radius - E.inner.inset).stroke({
          width: tools.hair(E.inner.width),
          color: CUT,
          alpha: E.inner.alpha,
        });
      }
      if (kind === 'enemy') {
        for (const inset of E.enemy.insets) {
          g.circle(0, 0, radius - inset).stroke({ width: tools.hair(E.enemy.width), color: INK });
        }
      }
      if (capital && !occupied) {
        g.star(0, 0, 5, radius * E.star.outer, radius * E.star.inner, -Math.PI / 2)
          .fill(DARK_PLATE)
          .stroke({ width: tools.hair(E.star.width), color: INK, join: 'miter' });
      }
    },
  };
}

/**
 * A province (DEC-23; Engraved, #847, mockup `provinceAt`): a dark disc, the owner's dot with an ink
 * ring, the opponent's with a second ink ring outside (the side without the hue); nobody's a thin
 * grey ring with a dot. `occupied`: units stand there, only the dark disc under the helmet.
 * `color`: the owner's colour (DEC-49).
 */
export function provinceBodySpec(
  kind: CityKind,
  occupied = false,
  color: number = kindColor(kind),
): BakeSpec {
  const P = PROVINCE_ENGRAVED;
  const reach = P.enemy.radius + P.enemy.width;
  const tint = kind === 'neutral' ? '' : String(color);
  return {
    key: `province:${kind}:${tint}:${occupied ? 'o' : ''}`,
    box: circleBox(reach + 1),
    draw(into, tools) {
      const g = graphics(into);
      g.circle(0, 0, P.plate).fill(DARK_PLATE);
      if (occupied) return;
      if (kind === 'neutral') {
        g.circle(0, 0, P.neutral.radius).stroke({
          width: tools.hair(P.neutral.width),
          color: NEUTRAL_STROKE,
        });
        g.circle(0, 0, P.neutral.dot).fill(NEUTRAL_STROKE);
        return;
      }
      g.circle(0, 0, P.dot).fill(color);
      g.circle(0, 0, P.rim.radius).stroke({ width: tools.hair(P.rim.width), color: INK });
      if (kind === 'enemy') {
        g.circle(0, 0, P.enemy.radius).stroke({ width: tools.hair(P.enemy.width), color: INK });
      }
    },
  };
}

/** Today's colour of a city kind (the viewer Lapis, the opponent Minium): the look without colours. */
function kindColor(kind: CityKind): number {
  return kind === 'you' ? YOU : kind === 'enemy' ? ENEMY : NEUTRAL_STROKE;
}

/** The colour of the warehouse stock of a city kind: the owner's `color` (DEC-49), grey for nobody. */
export function stockColor(kind: CityKind, color: number = kindColor(kind)): number {
  return kind === 'neutral' ? NEUTRAL_STROKE : color;
}

// --- Helmets (#784, variant Full of #775) ------------------------------------------------------------
// A helmet is baked sprites: the back (dark casing, strap and brim, the dome without a charge) and the
// charge fill (the whole dome, shown from the bottom by a crop of its frame, `BakedSprite.cropBottom`),
// or, with unknown numbers, the back and the beads of its edge. All face right; a view flips them for
// the opponent (`scale.x = -1`).

function helmetBox(h: Helmet): Box {
  const e = helmetExtent(h);
  return { x: e.left, y: e.top, width: e.right - e.left, height: e.bottom - e.top };
}

/**
 * The back of a helmet `width` wide (Engraved, #847; Soft, #1077): the dark casing round the dome, the
 * strap and the brim (thicker in a city, where it parts the icon from the city disc), the dome without
 * a charge (`spentDome`) in an outline of the side's `color`; the charge fill covers it from below. The
 * strap and the brim are ink lines, or in the colour when no unit has a charge (`spent`): nothing on a
 * spent helmet is ivory. `dashed` (numbers unknown, a memory): the dome on a see-through plate and a
 * pale strap; its beaded outline is `helmetBeadsSpec`.
 */
export function helmetBackSpec(
  kind: HelmetKind,
  width: number,
  color: number,
  look: 'solid' | 'spent' | 'dashed',
  inside: boolean,
): BakeSpec {
  const h = helmet(kind, width);
  const E = HELMET_ENGRAVED;
  const casing = E.casing + (inside ? E.inside : 0);
  const box = helmetBox(h);
  return {
    key: `hel-back:${kind}:${String(width)}:${String(color)}:${look}:${inside ? 'i' : ''}`,
    box: { x: box.x - 1, y: box.y - 1, width: box.width + 2, height: box.height + 2 },
    draw(into, tools) {
      const g = graphics(into);
      if (look === 'dashed') {
        g.poly(flat(h.dome)).fill({ color: DARK_PLATE, alpha: E.unknownPlate });
        for (const line of gear(h)) {
          polyline(g, line).stroke({
            width: tools.hair(0.9),
            color: lighten(color, E.pale),
            cap: 'round',
            join: 'round',
          });
        }
        return;
      }
      inkHelmetBack(g, h, kind, color, look === 'spent', casing, (w) => tools.hair(w));
    },
  };
}

/** The box of the charge fill: the dome and a margin; its bottom is the bottom of the dome plus 1. */
function helmetLevelBox(h: Helmet): Box {
  const top = h.domeTop - 1;
  return {
    x: h.bounds.x - 1,
    y: top,
    width: h.bounds.width + 2,
    height: h.domeBottom + 1 - top,
  };
}

/**
 * The charge fill of a helmet (shown from the bottom up): the whole dome solid in the side's colour. It
 * brings its ink edge with it, cut at the level: the edge over it stays that of a dome without a charge.
 */
export function helmetLevelSpec(kind: HelmetKind, width: number, color: number): BakeSpec {
  const h = helmet(kind, width);
  const box = helmetLevelBox(h);
  const grow = 1.2;
  return {
    key: `hel-level:${kind}:${String(width)}:${String(color)}`,
    box: { ...box, x: box.x - grow, width: box.width + 2 * grow },
    draw(into, tools) {
      inkHelmetLevel(graphics(into), h, color, (w) => tools.hair(w));
    },
  };
}

/**
 * The edge of a helmet whose numbers are unknown or a memory: a row of pale beads along the dome (a
 * stippled contour, not a dash).
 */
export function helmetBeadsSpec(kind: HelmetKind, width: number, color: number): BakeSpec {
  const h = helmet(kind, width);
  const { bead, pale } = HELMET_ENGRAVED;
  const box = helmetLevelBox(h);
  const grow = 2.2;
  return {
    key: `hel-beads:${kind}:${String(width)}:${String(color)}`,
    box: {
      x: box.x - grow,
      y: box.y - grow,
      width: box.width + 2 * grow,
      height: box.height + 2 * grow,
    },
    draw(into) {
      const g = graphics(into);
      const k = width / 40;
      for (const p of beadsAlong(h.dome, Math.max(12, Math.round(bead.count * Math.min(1, k)))))
        g.circle(p.x, p.y, Math.max(0.5, bead.radius * Math.min(1, k * 1.2)));
      g.fill(lighten(color, pale));
    },
  };
}

/** `n` points evenly along a closed outline (the beads of a stippled contour). */
function beadsAlong(polygon: readonly Point[], n: number): Point[] {
  const lengths: number[] = [];
  let total = 0;
  polygon.forEach((p, i) => {
    const q = polygon[(i + 1) % polygon.length] ?? p;
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    lengths.push(d);
    total += d;
  });
  const out: Point[] = [];
  let i = 0;
  let walked = 0;
  for (let k = 0; k < n; k++) {
    const at = (k / n) * total;
    while (i < polygon.length - 1 && walked + (lengths[i] ?? 0) < at) {
      walked += lengths[i] ?? 0;
      i++;
    }
    const p = polygon[i] ?? { x: 0, y: 0 };
    const q = polygon[(i + 1) % polygon.length] ?? p;
    const d = lengths[i] ?? 0;
    const t = d > 0 ? (at - walked) / d : 0;
    out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
  }
  return out;
}

/**
 * The helmet of one unit in the line-up of a fight, facing right (the opponent's is flipped where it is
 * placed): charged, the dome solid in the side's colour behind an ink edge; spent, Soft (#1077): the
 * dome of `spentDome` in an outline of that colour, heavier than the ink edge, since it is all that is
 * left of the colour. Both on a dark casing.
 */
export function helmetChipSpec(
  state: 'charged' | 'empty',
  enemy: boolean,
  color: number,
): BakeSpec {
  const kind: HelmetKind = enemy ? 'enemy' : 'own';
  const h = helmet(kind, CHIP_HELMET_WIDTH);
  const box = helmetBox(h);
  const grow = HELMET_ENGRAVED.casing / 2;
  return {
    key: `hel-chip:${state}:${kind}:${String(color)}`,
    box: {
      x: box.x - grow,
      y: box.y - grow,
      width: box.width + 2 * grow,
      height: box.height + 2 * grow,
    },
    draw(into, tools) {
      inkChip(graphics(into), state, kind, color, (w) => tools.hair(w));
    },
  };
}

/**
 * A unit lost in a fight, C Struck (#1110): the helmet of `helmetChipSpec` gone dim, without an ink edge, a
 * casing or a hatch, and a small ink cross on it. Not the refusal of a move (`overlayView.ts`): that
 * is a cross on a dark lozenge, on an arrow.
 */
export function fallenSpec(enemy: boolean, color: number): BakeSpec {
  const kind: HelmetKind = enemy ? 'enemy' : 'own';
  const box = helmetBox(helmet(kind, CHIP_HELMET_WIDTH));
  const grow = FALLEN_LOOK.rim.width / 2;
  return {
    key: `fallen:${kind}:${String(color)}`,
    box: {
      x: box.x - grow,
      y: box.y - grow,
      width: box.width + 2 * grow,
      height: box.height + 2 * grow,
    },
    draw(into, tools) {
      const rim = graphics(into);
      rim.alpha = FALLEN_LOOK.rim.alpha;
      inkFallenRim(rim, kind, (w) => tools.hair(w));
      inkFallen(graphics(into), kind, color, (w) => tools.hair(w));
    },
  };
}

/**
 * The arrow of a bounce (#1160) in its own frame (`bounceLayout.ts`): the dark casing of the whole of it, the
 * blow, the head, the line in the colour of its side. `hair`: the thinnest line.
 */
export function inkBounce(g: Graphics, shape: BounceShape, color: number, hair: number): void {
  const line = (points: readonly Point[]): Graphics => {
    points.forEach((p, i) => (i === 0 ? g.moveTo(p.x, p.y) : g.lineTo(p.x, p.y)));
    return g;
  };
  const { blow } = BOUNCE;
  const { width } = RIBBON_ENGRAVED.attack;
  const round = { cap: 'round', join: 'round' } as const;
  line(shape.body).stroke({ width: width + BOUNCE.casing, color: CASING, ...round });
  for (const tick of shape.blow)
    line(tick).stroke({ width: blow.casing, color: CASING, alpha: blow.casingAlpha, ...round });
  for (const tick of shape.blow)
    line(tick).stroke({ width: Math.max(blow.ink, hair), color: INK, ...round });
  const { at, dir } = pointAlong(shape.path, pathLength(shape.path));
  const { ringHead } = REWIND;
  const head = flat(barbHead(at, dir, ringHead.length, ringHead.width));
  g.poly(head).stroke({ width: ringHead.casing, color: CASING, join: 'round' });
  g.poly(head).fill(color);
  line(shape.body).stroke({ width: Math.max(width, hair), color, ...round });
}

/**
 * The finished arrow of a bounce round a helmet `width` wide (a whole number: the view scales the rest away),
 * faded as one piece. `hair`: the thinnest line, in tenths of its unit, so the keys stay few. It is turned
 * with its road, so it is baked at twice the density.
 */
export function bounceSpec(width: number, color: number, hair: number): BakeSpec {
  const thin = Math.max(BOUNCE.blow.ink, Math.round(hair * 10) / 10);
  const r = bounceRadius(width);
  const reach = r + BOUNCE.blow.gap + BOUNCE.blow.length + 3;
  return {
    key: `bounce:${String(width)}:${String(color)}:${String(thin)}`,
    box: circleBox(Math.ceil(reach)),
    density: 2,
    draw(into) {
      const shape = bounceShape(r);
      if (shape !== null) inkBounce(graphics(into), shape, color, thin);
    },
  };
}

/** The squares of the head of a bonus shot (#812): `outer` is the larger, `inner` carries the middle one. */
export type OctaPart = 'outer' | 'inner';

/**
 * The octagram of a bonus shot, Engraved (#856; mockup `octagram`): the sides of its two squares and the
 * weights of its lines, baked at twice the size it is drawn at (`OCTA_LOOK.bake`) so it stays crisp
 * zoomed in. The inner square is `ETCH.octa` world units at 100 %, the outer 1.3 times that.
 */
export const OCTA_LOOK = {
  bake: 2,
  inner: 16,
  outer: 20.8,
  edge: 2.2,
  rule: 1.4,
  casing: 2,
} as const;

/**
 * One square of the octagram head of a bonus shot (#812; Engraved, #856): the outer square is the dark
 * plate with an ink edge and an inner ink rule, the inner square is solid in the side's colour on a dark
 * casing with a small middle square, ink for the own side and dark for the opponent's (the side reads
 * without the hue). The origin is the middle; both squares are drawn upright, the view turns them.
 */
export function octagramSpec(part: OctaPart, enemy: boolean, color: number): BakeSpec {
  const half = (part === 'outer' ? OCTA_LOOK.outer : OCTA_LOOK.inner) / 2;
  return {
    key: `octa:${part}:${enemy ? 'e' : 'o'}:${String(color)}`,
    box: circleBox(Math.ceil(half * Math.SQRT2) + 3),
    draw(into) {
      const g = graphics(into);
      if (part === 'outer') {
        g.rect(-half, -half, 2 * half, 2 * half)
          .fill(DARK_PLATE)
          .stroke({ width: OCTA_LOOK.edge, color: INK, join: 'miter' });
        const rule = half * 0.8;
        g.rect(-rule, -rule, 2 * rule, 2 * rule).stroke({
          width: OCTA_LOOK.rule,
          color: INK,
          join: 'miter',
        });
        return;
      }
      g.rect(-half, -half, 2 * half, 2 * half)
        .fill(color)
        .stroke({ width: OCTA_LOOK.casing, color: CASING, join: 'miter' });
      const m = half * 0.32;
      g.rect(-m, -m, 2 * m, 2 * m).fill(enemy ? CASING : INK);
    },
  };
}

/** The number beside one chevron of a badge (a shared style: the baked texts are destroyed, not it). */
const badgeStyles = new Map<string, TextStyle>();
function badgeTextStyle(size: number, color: number): TextStyle {
  const key = `${String(size)}:${String(color)}`;
  let style = badgeStyles.get(key);
  if (style === undefined) {
    style = new TextStyle({
      fontFamily: 'system-ui, sans-serif',
      fontSize: badgeFont(size),
      fontWeight: '800',
      fill: color,
      stroke: { color: CUT, width: 3, join: 'round' },
    });
    badgeStyles.set(key, style);
  }
  return style;
}

/**
 * An advantage or disadvantage badge (#791, variant 8 "Chevrons" of #776, ui-style 32): up to
 * three chevrons tell the count by strokes (green up, red down), each with a dark outline under it
 * (3:1 on every terrain); above three one chevron and the number, "9+" above nine. The key is
 * bounded: direction, the count capped (`badgeCount`), the size (the map or a line-up).
 */
export function chevronBadgeSpec(dir: BadgeDir, count: number, size: number): BakeSpec {
  const n = badgeCount(count);
  const label = badgeLabel(n);
  const labelWidth = badgeLabelWidth(size, n);
  const color = dir === 'up' ? BADGE_UP : BADGE_DOWN;
  return {
    key: `badge:${dir}:${String(n)}:${String(size)}`,
    box: badgeBox(size, n, labelWidth),
    draw(into) {
      const strokes = chevronStrokes(dir, size, n);
      const width = size * BADGE.stroke;
      const g = graphics(into);
      // The dark outline of every chevron first, then the colour over it.
      for (const [tone, w] of [
        [CUT, width + BADGE.outline],
        [color, width],
      ] as const) {
        for (const stroke of strokes) polyline(g, stroke);
        g.stroke({ width: w, color: tone, cap: 'round', join: 'round' });
      }
      if (label !== '') {
        const text = into.addChild(
          new Text({ text: label, style: badgeTextStyle(size, color), anchor: { x: 0, y: 0.5 } }),
        );
        text.position.set(size * 0.56 + size * 0.1, 0);
      }
    },
  };
}
