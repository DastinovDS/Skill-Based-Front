/**
 * The pictures of the signs at the screen edge (ui-style 94, form 2 Tab): a tab like that of a card index, its
 * wide side on the edge of the screen, and what happens at the city on it. Outlines as numbers and path data, css
 * px round the middle of the tab; `EdgeSigns.svelte` has the colours, `edgeSigns.ts` puts them on the screen.
 */
import type { CityThreatKind } from '../match/cityThreats.ts';
import { ENGRAVED } from '../theme/tokens.ts';
import { HELMET_PATHS, type HelmetKind } from '../units/helmet.ts';
import { OUT, REACH, upright, type Side } from './edgePiles.ts';

/** An SVG element: its name, its attributes (`class` has the colours) and what is in it. */
export interface Shape {
  readonly tag: 'g' | 'path' | 'circle';
  readonly attrs: Readonly<Record<string, string>>;
  readonly inside?: readonly Shape[];
}

/** What a tab tells: the kind, the way (radians) from the city to where the plan starts, its side of the screen. */
export interface Told {
  readonly kind: CityThreatKind;
  readonly way: number;
  readonly side: Side;
}

const f = (x: number): string => String(Math.round(x * 100) / 100);
const path = (d: string, cls: string, width: number, more: Record<string, string> = {}): Shape => ({
  tag: 'path',
  attrs: { d, class: cls, 'stroke-width': f(width), ...more },
});
const group = (transform: string, inside: readonly Shape[]): Shape => ({
  tag: 'g',
  attrs: { transform },
  inside,
});

/** The helmet of a side as on the map, `w` wide, its middle at (`x`, `y`). */
function helmet(side: HelmetKind, x: number, y: number, w: number): Shape {
  const { dome, strap, band } = HELMET_PATHS[side];
  const k = w / 100;
  const line = 1.25 / k;
  const left = side === 'enemy' ? x + w / 2 : x - w / 2;
  const turn = `translate(${f(left)} ${f(y - w * 0.52)}) scale(${(side === 'enemy' ? -k : k).toFixed(4)} ${k.toFixed(4)})`;
  return group(turn, [
    path(dome, 'line casing', line * 3.2),
    path(strap, 'line casing', line * 2.8),
    path(strap, 'line ivory', line),
    path(dome, `${side} ivory`, line),
    ...(band === null ? [] : [path(band, 'line ivory', line * 0.8)]),
  ]);
}

/** The own city as on the map: its disc in the player's colour in a ring of ink. */
function city(x: number, y: number, r: number): Shape[] {
  const at = { cx: f(x), cy: f(y) };
  return [
    { tag: 'circle', attrs: { ...at, r: f(r + 2.6), class: 'dark' } },
    { tag: 'circle', attrs: { ...at, r: f(r), class: 'own' } },
    { tag: 'circle', attrs: { ...at, r: f(r + 1.2), class: 'line ink', 'stroke-width': '1.1' } },
  ];
}

/**
 * The enemy's flag, its pole planted at (`x`, `y`). Ruled across, as everything of the enemy that must hold without
 * colour (the score bar, the arrow of an order).
 */
function flag(x: number, y: number, k: number): Shape[] {
  const pole = `M${f(x)} ${f(y)}V${f(y - 18.5 * k)}`;
  const [top, mid, low] = [y - 18 * k, y - 13 * k, y - 8 * k];
  const cloth = `M${f(x)} ${f(top)}H${f(x + 14.5 * k)}L${f(x + 10.6 * k)} ${f(mid)}L${f(x + 14.5 * k)} ${f(low)}H${f(x)}Z`;
  let cuts = '';
  for (let d = 1.6; d < 9; d += 2.5 / k) {
    cuts += `M${f(x + d * k)} ${f(y - 8.4 * k)}L${f(x + (d + 4.6) * k)} ${f(y - 17.6 * k)}`;
  }
  return [
    path(pole, 'line casing', 4.4),
    path(cloth, 'enemy casing', 3.8),
    path(cloth, 'enemy ink', 1),
    path(cuts, 'line casing', 0.85),
    path(pole, 'line ink', 1.7),
  ];
}

/** The enemy's order as on the map: a ruled body with a full head, from `tail` to `tip` px out on the way it comes. */
function arrow(way: number, tail: number, tip: number, k = 1): Shape {
  const neck = tip + 7 * k;
  const [h, b] = [5.8 * k, 2.7 * k];
  const body = `M${f(tail)} ${f(-b)}H${f(neck)}V${f(-h)}L${f(tip)} 0L${f(neck)} ${f(h)}V${f(b)}H${f(tail)}Z`;
  let cuts = '';
  for (let x = neck + 1.6; x < tail - 0.6; x += 2.1) {
    cuts += `M${f(x)} ${f(b - 0.5)}L${f(x + 1.4)} ${f(0.5 - b)}`;
  }
  return group(`rotate(${f((way * 180) / Math.PI)})`, [
    path(body, 'enemy casing', 3.6),
    path(body, 'enemy ink sharp', 0.9),
    path(cuts, 'line casing', 0.85),
  ]);
}

/**
 * What stands on the top tab: the own helmet and an order on its way to it, two helmets against each other, the
 * enemy's flag on the own city.
 */
export function picture({ kind, way }: Told): Shape[] {
  if (kind === 'fight') return [helmet('own', -7.4, 0, 15.4), helmet('enemy', 7.4, 0, 15.4)];
  if (kind === 'taken') return [...flag(-3.4, 5.6, 1), ...city(-3.4, 5.6, 6.2)];
  return [helmet('own', -Math.cos(way) * 6, -Math.sin(way) * 6, 15.5), arrow(way, 15, 2)];
}

/** The same in small, on the edge of a tab that looks out from behind: two helmets, the arrow alone, the flag alone. */
export function smallPicture({ kind, way, side }: Told): Shape[] {
  if (kind === 'taken') return flag(-4.8, 5.6, 0.62);
  if (kind === 'plan') return [arrow(way, 6.4, -6.4, 0.76)];
  const [x, y] = upright(side) ? [0, 6] : [6.6, 0];
  return [helmet('own', -x, -y, 10.4), helmet('enemy', x, y, 10.4)];
}

/** Where the small picture stands on a tab `back` places behind: on the part that looks out. */
export function smallAt(side: Side, back: number): { x: number; y: number } {
  const deep = 9 + REACH.lip * back;
  return { x: -OUT[side].x * deep || 0, y: -OUT[side].y * deep || 0 };
}

/** The outlines are drawn for the right edge and turned to the others, degrees. */
export const TURN: Readonly<Record<Side, number>> = { right: 0, bottom: 90, left: 180, top: -90 };

/**
 * The outline of a tab, `d` px further in. One `back` places behind is taller and a little narrower, as in a drawer.
 */
export function outline(back: number, d = 0): string {
  const edge = REACH.edge - 2 - d;
  const h = 17 + REACH.lip * back - d;
  const narrow = 16.5 - 1.2 * back - d * 0.95;
  const wide = 23 - 1.2 * back - d * 1.25;
  return (
    `M${f(edge)} ${f(-wide)}L${f(6 - h)} ${f(-narrow)}Q${f(-h)} ${f(1 - narrow)} ${f(-h)} ${f(6 - narrow)}` +
    `V${f(narrow - 6)}Q${f(-h)} ${f(narrow - 1)} ${f(6 - h)} ${f(narrow)}L${f(edge)} ${f(wide)}Z`
  );
}

/** The length of the rim in the units of its dashes, and the dashes: `solid` 0 is broken (a plan), 1 is whole. */
export function rimDashes(back: number, solid: number): { length: number; dash: string } {
  const length = (14 + 3 * Math.round(back)) * 10;
  const gap = 3.6 * (1 - solid);
  return { length, dash: gap < 0.05 ? 'none' : `${f(10 - gap)} ${f(gap)}` };
}

const channel = (colour: number, shift: number): number => (colour >> shift) & 0xff;

/** The amber of the rim, lighter by the beat (0..1) of a call for attention. */
export function rimAmber(beat: number): string {
  const part = (shift: number): number => {
    const from = channel(ENGRAVED.warn, shift);
    return Math.round(from + (255 - from) * 0.35 * beat);
  };
  return `rgb(${String(part(16))} ${String(part(8))} ${String(part(0))})`;
}
