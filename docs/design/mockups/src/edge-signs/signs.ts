/**
 * The signs at the edge of the screen, drawn: a city out of view and what happens there. A tab, like that of a
 * card index, its wide side on the edge of the screen. SVG text, css px, the middle of the picture at (0, 0).
 * Pure functions.
 */
import { HELMET_PATHS } from '@client/units/helmet.ts';
import { OUT, REACH, upright, type Side } from './piles.ts';
import type { Kind } from './threats.ts';

const PLATE = '#0e0c09';
/** The plate of a tab behind another one. */
const BEHIND = '#231e16';
const CASING = '#060504';
const INK = '#ece4d1';
const IVORY = '#ccc0a6';
export const AMBER = '#e6ab42';

export interface Look {
  readonly kind: Kind;
  /** The way (radians) from the city to where the plan starts. */
  readonly way: number;
  readonly side: Side;
  readonly own: string;
  readonly enemy: string;
  /** 0: the rim is broken, 1: whole. */
  readonly solid: number;
  /** 0..1, the beat: the rim lightens. */
  readonly beat: number;
  /** Its place in the pile: 0 on top, 1 and 2 behind it; between two while it moves. */
  readonly back: number;
}

const f = (x: number): string => x.toFixed(2);
const mix = (a: string, b: string, q: number): string => {
  const at = (s: string, i: number): number => parseInt(s.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(at(a, i) + (at(b, i) - at(a, i)) * q).toString(16).padStart(2, '0')).join('')}`;
};

/** The helmet of a side as on the map, `w` wide, its middle at (`x`, `y`). */
export function helmet(side: 'own' | 'enemy', x: number, y: number, w: number, colour: string, edge = IVORY, cut = CASING): string {
  const p = HELMET_PATHS[side];
  const k = w / 100;
  const turn = side === 'enemy' ? `translate(${f(x + w / 2)} ${f(y - w * 0.52)}) scale(${f(-k * 1000)}e-3 ${f(k * 1000)}e-3)` : `translate(${f(x - w / 2)} ${f(y - w * 0.52)}) scale(${f(k * 1000)}e-3)`;
  const line = 1.25 / k;
  return (
    `<g transform="${turn}" fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${p.dome}" stroke="${cut}" stroke-width="${f(line * 3.2)}"/><path d="${p.strap}" stroke="${cut}" stroke-width="${f(line * 2.8)}"/>` +
    `<path d="${p.strap}" stroke="${edge}" stroke-width="${f(line)}"/><path d="${p.dome}" fill="${colour}" stroke="${edge}" stroke-width="${f(line)}"/>` +
    (p.band === null ? '' : `<path d="${p.band}" stroke="${edge}" stroke-width="${f(line * 0.8)}"/>`) +
    '</g>'
  );
}

/** A city as on the map: its body in the colour of the owner in an ink ring. */
const city = (x: number, y: number, r: number, colour: string): string =>
  `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r + 2.6)}" fill="${CASING}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${colour}"/><circle cx="${f(x)}" cy="${f(y)}" r="${f(r + 1.2)}" fill="none" stroke="${INK}" stroke-width="1.1"/>`;

/** The enemy's flag, its pole planted at (`x`, `y`). Ruled across, as everything of the enemy that must hold without
 * colour (the score bar, the arrow of an order). */
function flag(x: number, y: number, k: number, enemy: string): string {
  const pole = `M${f(x)} ${f(y)}V${f(y - 18.5 * k)}`;
  const cloth = `M${f(x)} ${f(y - 18 * k)}H${f(x + 14.5 * k)}L${f(x + 10.6 * k)} ${f(y - 13 * k)}L${f(x + 14.5 * k)} ${f(y - 8 * k)}H${f(x)}Z`;
  let cuts = '';
  for (let d = 1.6; d < 9; d += 2.5 / Math.min(1, k)) cuts += `M${f(x + d * k)} ${f(y - 8.4 * k)}L${f(x + (d + 4.6) * k)} ${f(y - 17.6 * k)}`;
  return (
    `<path d="${pole}" stroke="${CASING}" stroke-width="4.4" stroke-linecap="round"/><path d="${cloth}" fill="${enemy}" stroke="${CASING}" stroke-width="3.8" stroke-linejoin="round"/>` +
    `<path d="${cloth}" fill="${enemy}" stroke="${INK}" stroke-width="1" stroke-linejoin="round"/><path d="${cuts}" stroke="${CASING}" stroke-width=".85"/><path d="${pole}" stroke="${INK}" stroke-width="1.7" stroke-linecap="round"/>`
  );
}

/** The enemy's order as on the map: a body ruled across with a full head, from `tail` to `tip` px out on the way it comes. */
function arrow(way: number, tail: number, tip: number, enemy: string, k = 1): string {
  const head = 7 * k;
  const [h, b] = [5.8 * k, 2.7 * k];
  const pts = [[tail, -b], [tip + head, -b], [tip + head, -h], [tip, 0], [tip + head, h], [tip + head, b], [tail, b]].map((p) => p.map((v) => f(v as number)).join(',')).join(' ');
  let cuts = '';
  for (let x = tip + head + 1.6; x < tail - 0.6; x += 2.1) cuts += `M${f(x)} ${f(b - 0.5)}L${f(x + 1.4)} ${f(0.5 - b)}`;
  return `<g transform="rotate(${f((way * 180) / Math.PI)})"><polygon points="${pts}" fill="${enemy}" stroke="${CASING}" stroke-width="3.6" stroke-linejoin="round"/><polygon points="${pts}" fill="${enemy}" stroke="${INK}" stroke-width=".9" stroke-linejoin="miter"/><path d="${cuts}" stroke="${CASING}" stroke-width=".85"/></g>`;
}

/** What stands in the middle: the own helmet and an order on its way to it, two helmets against each other, their flag on the own city. */
function picture(l: Look): string {
  if (l.kind === 'fight') return helmet('own', -7.4, 0, 15.4, l.own) + helmet('enemy', 7.4, 0, 15.4, l.enemy);
  if (l.kind === 'taken') return flag(-3.4, 5.6, 1, l.enemy) + city(-3.4, 5.6, 6.2, l.own);
  return helmet('own', -Math.cos(l.way) * 6, -Math.sin(l.way) * 6, 15.5, l.own) + arrow(l.way, 15, 2, l.enemy);
}

/** The same in small, on the edge of a tab that looks out from behind: the two helmets, the arrow alone, the flag alone. */
function small(l: Look): string {
  if (l.kind === 'taken') return flag(-4.8, 5.6, 0.62, l.enemy);
  if (l.kind === 'plan') return arrow(l.way, 6.4, -6.4, l.enemy, 0.76);
  const [x, y] = upright(l.side) ? [0, 6] : [6.6, 0];
  return helmet('own', -x, -y, 10.4, l.own) + helmet('enemy', x, y, 10.4, l.enemy);
}

const ANGLE: Readonly<Record<Side, number>> = { right: 0, bottom: 90, left: 180, top: -90 };

/** The outline `d` px further in. A tab further back is taller and a little narrower, as in a drawer. */
function outline(back: number, d: number): string {
  const [e, h, n, w] = [REACH.edge - 2 - d, 17 + REACH.lip * back - d, 16.5 - 1.2 * back - d * 0.95, 23 - 1.2 * back - d * 1.25];
  return `M${f(e)} ${f(-w)}L${f(6 - h)} ${f(-n)}Q${f(-h)} ${f(1 - n)} ${f(-h)} ${f(6 - n)}V${f(n - 6)}Q${f(-h)} ${f(n - 1)} ${f(6 - h)} ${f(n)}L${f(e)} ${f(w)}Z`;
}

/** A tab. The rim is broken for a plan; a fight has a second, fine line inside it; a city that is taken has a heavy
 * one in the enemy's colour. */
export function draw(l: Look): string {
  const tone = mix(l.kind === 'taken' ? l.enemy : AMBER, '#ffffff', 0.35 * l.beat);
  const gap = 3.6 * (1 - l.solid);
  const dashes = 14 + 3 * Math.round(l.back);
  const dash = gap < 0.05 ? '' : ` pathLength="${String(dashes * 10)}" stroke-dasharray="${f(10 - gap)} ${f(gap)}" stroke-dashoffset="${f((10 - gap) / 2)}"`;
  const path = outline(l.back, 0);
  const inside = l.kind === 'fight' ? `<path d="${outline(l.back, 2.7)}" fill="none" stroke="${tone}" stroke-opacity="${f(0.75 * l.solid)}" stroke-width=".8"/>` : '';
  const rim =
    `<path d="${path}" fill="${mix(PLATE, BEHIND, Math.min(1, l.back))}" fill-opacity=".97" stroke="${CASING}" stroke-width="4.4" stroke-linejoin="round"/>` +
    `${inside}<path d="${path}" fill="none" stroke="${tone}" stroke-width="${l.kind === 'taken' ? '3.42' : '1.8'}" stroke-linejoin="round"${dash}/>`;
  // The picture gives way to the small one while the tab goes behind: a tab is never blank.
  const lip = Math.min(1, l.back);
  const top = 1 - lip;
  const o = OUT[l.side];
  const deep = -(17 + REACH.lip * l.back - 8);
  return (
    `<g transform="rotate(${String(ANGLE[l.side])})">${rim}</g>` +
    (top > 0 ? `<g opacity="${f(top)}">${picture(l)}</g>` : '') +
    (lip > 0 ? `<g opacity="${f(lip)}" transform="translate(${f(o.x * deep)} ${f(o.y * deep)})">${small(l)}</g>` : '')
  );
}
