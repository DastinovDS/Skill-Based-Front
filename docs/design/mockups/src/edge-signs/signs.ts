/**
 * The signs at the edge of the screen, drawn: a city out of view and what happens there. SVG text, css px,
 * the middle of the picture at (0, 0). Five forms that differ in how the sign belongs to the edge; the
 * three pictures (they come, they fight, it is taken) are the same in all but the first proposal and the
 * inset. Pure functions.
 */
import { HELMET_PATHS } from '@client/units/helmet.ts';
import type { Kind } from './threats.ts';

export type FormId = 'P' | '1' | '2' | '3' | '4';
export type Side = 'left' | 'right' | 'top' | 'bottom';

const PLATE = '#0e0c09';
/** The plate of a sign behind another one. */
const BEHIND = '#29231a';
const CASING = '#060504';
const INK = '#ece4d1';
const IVORY = '#ccc0a6';
export const AMBER = '#e6ab42';

export interface Look {
  readonly form: FormId;
  readonly kind: Kind;
  /** The way (radians) from the city to where the plan starts. */
  readonly way: number;
  /** Own units stand in the city. */
  readonly held: boolean;
  readonly side: Side;
  /** The way (radians) from the sign to the city, on the screen. */
  readonly out: number;
  readonly own: string;
  readonly enemy: string;
  /** 0: the rim is broken, 1: whole. */
  readonly solid: number;
  /** 0..1, the beat: the rim lightens. */
  readonly beat: number;
  /** A sign behind another one: only its edge shows. */
  readonly behind?: boolean;
  /** The piece of the map for the inset. */
  readonly ground?: string;
}

const f = (x: number): string => x.toFixed(2);
const mix = (a: string, b: string, q: number): string => {
  const at = (s: string, i: number): number => parseInt(s.slice(1 + 2 * i, 3 + 2 * i), 16);
  return `#${[0, 1, 2].map((i) => Math.round(at(a, i) + (at(b, i) - at(a, i)) * q).toString(16).padStart(2, '0')).join('')}`;
};

/** How far a sign reaches: from its middle to the edge of the screen, along the edge to each side, into the screen. */
export const REACH: Readonly<Record<FormId, { edge: number; along: number; deep: number; step: number }>> = {
  P: { edge: 25, along: 18, deep: 18, step: 12 },
  '1': { edge: 27, along: 19, deep: 19, step: 14 },
  '2': { edge: 21, along: 25, deep: 19, step: 16 },
  '3': { edge: 26, along: 25, deep: 22, step: 10 },
  '4': { edge: 24, along: 19, deep: 19, step: 14 },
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

/** The own city with the enemy's flag planted on it: they have it. */
function fallen(x: number, y: number, k: number, own: string, enemy: string): string {
  const pole = `M${f(x)} ${f(y)}V${f(y - 18.5 * k)}`;
  const flag = `M${f(x)} ${f(y - 18 * k)}H${f(x + 14.5 * k)}L${f(x + 10.6 * k)} ${f(y - 13 * k)}L${f(x + 14.5 * k)} ${f(y - 8 * k)}H${f(x)}Z`;
  // Ruled across, as everything of the enemy that must hold without colour (the score bar, the arrow of an order).
  let cuts = '';
  for (let d = 1.6; d < 9; d += 2.5) cuts += `M${f(x + d * k)} ${f(y - 8.4 * k)}L${f(x + (d + 4.6) * k)} ${f(y - 17.6 * k)}`;
  return (
    `<path d="${pole}" stroke="${CASING}" stroke-width="4.4" stroke-linecap="round"/><path d="${flag}" fill="${enemy}" stroke="${CASING}" stroke-width="3.8" stroke-linejoin="round"/>` +
    `<path d="${flag}" fill="${enemy}" stroke="${INK}" stroke-width="1" stroke-linejoin="round"/><path d="${cuts}" stroke="${CASING}" stroke-width=".85"/><path d="${pole}" stroke="${INK}" stroke-width="1.7" stroke-linecap="round"/>` +
    city(x, y, 6.2 * k, own)
  );
}

/** The enemy's order as on the map: a body ruled across with a full head, from `tail` to `tip` px out on the way it comes. */
export function arrow(way: number, tail: number, tip: number, enemy: string, k = 1): string {
  const head = 7 * k;
  const [h, b] = [5.8 * k, 2.7 * k];
  const pts = [[tail, -b], [tip + head, -b], [tip + head, -h], [tip, 0], [tip + head, h], [tip + head, b], [tail, b]].map((p) => p.map((v) => f(v as number)).join(',')).join(' ');
  let cuts = '';
  for (let x = tip + head + 1.6; x < tail - 0.6; x += 2.1) cuts += `M${f(x)} ${f(b - 0.5)}L${f(x + 1.4)} ${f(0.5 - b)}`;
  return `<g transform="rotate(${f((way * 180) / Math.PI)})"><polygon points="${pts}" fill="${enemy}" stroke="${CASING}" stroke-width="3.6" stroke-linejoin="round"/><polygon points="${pts}" fill="${enemy}" stroke="${INK}" stroke-width=".9" stroke-linejoin="miter"/><path d="${cuts}" stroke="${CASING}" stroke-width=".85"/></g>`;
}

/** What stands in the middle: the own city and an order on its way to it, two helmets against each other, their flag on the own city. */
export function picture(l: Look, k = 1): string {
  if (l.behind === true) return '';
  if (l.kind === 'fight') return helmet('own', -7.4 * k, 0, 15.4 * k, l.own) + helmet('enemy', 7.4 * k, 0, 15.4 * k, l.enemy);
  if (l.kind === 'taken') return fallen(-3.4 * k, 5.6 * k, k, l.own, l.enemy);
  const [c, s] = [Math.cos(l.way), Math.sin(l.way)];
  const back = 6 * k;
  const [x, y] = [-c * back, -s * back];
  return (l.held ? helmet('own', x, y, 15.5 * k, l.own) : city(x, y, 5.6 * k, l.own)) + arrow(l.way, 15 * k, (l.held ? 2 : 2.8) * k, l.enemy, k);
}

/** A rim along `path(0)`: the dark side, the plate, the line, broken or whole. A fight has a second, fine line inside it; a
 * city that is taken has a heavy one in the enemy's colour. `path(d)` runs `d` px further in. */
function rim(l: Look, path: (d: number) => string, dashes: number, line = 1.8, plate = true): string {
  const tone = mix(l.kind === 'taken' ? l.enemy : AMBER, '#ffffff', 0.35 * l.beat);
  const gap = 3.6 * (1 - l.solid);
  const dash = gap < 0.05 ? '' : ` pathLength="${String(dashes * 10)}" stroke-dasharray="${f(10 - gap)} ${f(gap)}" stroke-dashoffset="${f((10 - gap) / 2)}"`;
  const inside = l.kind === 'fight' ? `<path d="${path(2.7)}" fill="none" stroke="${tone}" stroke-opacity="${f(0.75 * l.solid)}" stroke-width=".8"/>` : '';
  const width = l.kind === 'taken' ? line * 1.9 : line;
  return (
    (plate ? `<path d="${path(0)}" fill="${l.behind === true ? BEHIND : PLATE}" fill-opacity=".97" stroke="${CASING}" stroke-width="${f(line + 2.6)}" stroke-linejoin="round"/>` : '') +
    `${inside}<path d="${path(0)}" fill="none" stroke="${tone}" stroke-width="${f(width)}" stroke-linejoin="round"${dash}/>`
  );
}

const ANGLE: Readonly<Record<Side, number>> = { right: 0, bottom: 90, left: 180, top: -90 };

/** 1 Pin: a round head drawn out to a point that touches the edge, on the way to the city. */
function pin(l: Look): string {
  const path = (inner: number): string => {
    const r = 17 - inner;
    const d = (26 * r) / 17;
    const a = Math.acos(r / d);
    const p = (q: number): string => `${f(r * Math.cos(q))} ${f(r * Math.sin(q))}`;
    return `M${f(d)} 0L${p(a)}A${f(r)} ${f(r)} 0 1 1 ${p(-a)}Z`;
  };
  return `<g transform="rotate(${f((l.out * 180) / Math.PI)})">${rim(l, path, 9)}</g>${picture(l)}`;
}

/** 2 Tab: it stands on the edge of the screen like the tab of a card index. */
function tab(l: Look): string {
  const path = (d: number): string => {
    const [e, h, n, w] = [19 - d, 17 - d, 16.5 - d * 0.95, 23 - d * 1.25];
    return `M${f(e)} ${f(-w)}L${f(6 - h)} ${f(-n)}Q${f(-h)} ${f(1 - n)} ${f(-h)} ${f(6 - n)}V${f(n - 6)}Q${f(-h)} ${f(n - 1)} ${f(6 - h)} ${f(n)}L${f(e)} ${f(w)}Z`;
  };
  return `<g transform="rotate(${String(ANGLE[l.side])})">${rim(l, path, 14)}</g>${picture(l)}`;
}

/** 3 Inset: a small sheet of the map with the city on it, in the frame of a sheet, a point to the edge. */
function inset(l: Look): string {
  const [w, h] = [23, 19];
  const box = (d: number): string => `M${f(d - w)} ${f(d - h)}H${f(w - d)}V${f(h - d)}H${f(d - w)}Z`;
  const deep = l.side === 'left' || l.side === 'right' ? w : h;
  const nib = `<g transform="rotate(${String(ANGLE[l.side])})"><path d="M${String(deep)} -6L${String(deep + 7)} 0L${String(deep)} 6Z" fill="${l.kind === 'taken' ? l.enemy : AMBER}" stroke="${CASING}" stroke-width="2.4" paint-order="stroke"/></g>`;
  const mark = picture(l, 1.05);
  return `${nib}<path d="${box(0)}" fill="${PLATE}" stroke="${CASING}" stroke-width="4.4"/>${l.ground ?? ''}${rim(l, box, 10, 1.8, false)}${mark}`;
}

/** 4 Rule: a round head on a short stretch of the line the capital has along the edge. */
function rule(l: Look): string {
  const tone = mix(l.kind === 'taken' ? l.enemy : AMBER, '#ffffff', 0.35 * l.beat);
  const half = 46;
  const x = 18.6;
  const gap = 5 * (1 - l.solid);
  const ground = `M${f(x + 6)} ${String(-half - 4)}C${f(x - 5)} ${String(-half + 14)} ${f(x - 7)} -24 ${f(x - 7)} 0C${f(x - 7)} 24 ${f(x - 5)} ${String(half - 14)} ${f(x + 6)} ${String(half + 4)}Z`;
  const line = (at: number, len: number, w: number): string =>
    `<path d="M${f(at)} ${String(-len)}V${String(len)}" stroke="${tone}" stroke-width="${f(w)}"${gap < 0.05 ? '' : ` pathLength="70" stroke-dasharray="${f(10 - gap * 0.7)} ${f(gap * 0.7)}" stroke-dashoffset="${f((10 - gap * 0.7) / 2)}"`}/>`;
  const circle = (d: number): string => {
    const r = f(16.5 - d);
    return `M0 -${r}A${r} ${r} 0 1 1 0 ${r}A${r} ${r} 0 1 1 0 -${r}Z`;
  };
  return `<g transform="rotate(${String(ANGLE[l.side])})"><path d="${ground}" fill="${PLATE}" fill-opacity=".86"/>${line(x + 2, half, 2.4)}${line(x - 2.2, half - 11, 1.2)}</g>${rim(l, circle, 8)}${picture(l)}`;
}

/** P: the first proposal, as the owner read it. The red is the colour of the enemy. */
function proposal(l: Look): string {
  const r = 15;
  const tone = l.kind === 'taken' ? l.enemy : mix(AMBER, '#ffffff', 0.35 * l.beat);
  const gap = 4 * (1 - l.solid);
  const dash = gap < 0.05 ? '' : ` stroke-dasharray="${f((2 * Math.PI * r) / 8 - gap)} ${f(gap)}"`;
  const nib = `<g transform="rotate(${f((l.out * 180) / Math.PI)})"><path d="M${String(r + 9)} 0L${String(r + 1)} 5V-5Z" fill="${tone}" stroke="${CASING}" stroke-width="2.4" paint-order="stroke"/></g>`;
  const wedge = l.kind === 'plan' ? `<g transform="rotate(${f((l.way * 180) / Math.PI)})"><path d="M${String(r - 6)} 0L${String(r + 1.5)} 4.6V-4.6Z" fill="${l.enemy}" stroke="${CASING}" stroke-width="2" paint-order="stroke"/></g>` : '';
  const inside =
    l.behind === true
      ? ''
      : l.kind === 'fight'
      ? helmet('own', -5.6, 0, 13.5, l.own) + helmet('enemy', 5.6, 0, 13.5, l.enemy)
      : l.kind === 'taken'
        ? helmet('enemy', 0, 0, 18, l.enemy)
        : l.held
          ? helmet('own', 0, 0, 17, l.own)
          : city(0, 0, 7, l.own);
  return `${nib}<circle r="${f(r + 2.6)}" fill="${PLATE}" fill-opacity=".94"/><circle r="${String(r)}" fill="none" stroke="${tone}" stroke-width="1.6"${dash}/>${inside}${wedge}`;
}

const FORMS: Readonly<Record<FormId, (l: Look) => string>> = { P: proposal, '1': pin, '2': tab, '3': inset, '4': rule };
export const draw = (l: Look): string => FORMS[l.form](l);
