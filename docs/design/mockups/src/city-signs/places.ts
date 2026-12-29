/**
 * What is drawn round a place in the looks of the mockup: its edge, how much it holds, its store and the
 * signs on the edge (victory points, the ground, too many units, hunger). Everything is drawn in css px
 * round the middle of the place, so it keeps a least size on the screen when the map is far away, as the
 * helmets and the names do. `Drawn` tells what stands where, for the measurements.
 */
import type { Graphics } from 'pixi.js';
import { fitReach, ringRadius, vpBadgeAt } from '@client/render/cityLayout.ts';
import { BADGE_DOWN, BADGE_UP, CUT, DARK_PLATE, INK, NEUTRAL_STROKE, VP, vpLozengeScale, WARN } from '@client/render/style.ts';

/**
 * `now`: the client's ring and store. `C`, `E`: round 1, with the ring or its bar. The rest say in
 * figures how much a place holds and have no ring.
 */
export type PlaceId = 'now' | 'C' | 'E' | 'F' | 'G' | 'H';

export interface Place {
  readonly kind: 'capital' | 'city' | 'province';
  readonly whose: 'own' | 'enemy' | 'nobody';
  /** The body of the city, world units. */
  readonly radius: number;
  readonly capacity: number;
  /** The units standing there; `null`: the player does not know. */
  readonly units: number | null;
  /** Between how many units stand there, as the view writes it, when the exact number is not known. */
  readonly span: string | null;
  /** A helmet with its number stands in the place now (a line-up has taken it out while it fights). */
  readonly helmet: boolean;
  readonly color: number;
  /** Charges in the store and its places; `null`: not known. */
  readonly stock: number | null;
  readonly room: number;
  /** Units there lack a charge and the store has none (the client's `!`). */
  readonly short: boolean;
  /** Victory points of a city; 0: no sign. */
  readonly vp: number;
  /** The ground helps (1 and more) or harms (-1) who defends here. */
  readonly ground: number;
  /** Units over the capacity: the share of the time left to the next one; `null`: none dies yet. */
  readonly over: { readonly n: number; readonly left: number | null } | null;
  /** Cut off: the share of the time left until the next charge goes. */
  readonly hunger: number | null;
  /** How far the setting `City capacity` shows it, 0 to 1: without it the store moves up to the edge. */
  readonly written: number;
  readonly zoom: number;
}

/** One place of a ring (a band of the circle) or of a store (a box), css px from the middle of the city. */
export interface Mark {
  readonly full: boolean;
  readonly band?: { readonly r0: number; readonly r1: number; readonly from: number; readonly to: number };
  readonly box?: Box;
}
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}
/** `room`: goes with the setting `City capacity`; `on`: stays. */
type Layer = 'room' | 'on';

export interface Drawn {
  readonly ring: Mark[];
  readonly store: Mark[];
  readonly words: { readonly text: string; readonly x: number; readonly y: number; readonly size: number; readonly color: number; readonly layer: Layer }[];
  /** Every sign with the box it covers. */
  readonly signs: { readonly sign: 'ring' | 'room' | 'store' | 'points' | 'capital' | 'ground' | 'over' | 'hunger' | 'short'; readonly box: Box }[];
  /** The middle line of the edge, css px. */
  readonly edge: number;
  /** Where the signs end under the city, css px. */
  readonly bottom: number;
}

/** Where a drawing goes: the edge and what always stays, what goes with the setting, the store. */
export interface Pens {
  readonly on: Graphics;
  readonly room: Graphics;
  readonly store: Graphics;
  /** Over the edge: the signs standing on it. */
  readonly top: Graphics;
}

const TOP = -Math.PI / 2;
const TURN = 2 * Math.PI;
const SEAT = 0.86;

/** How far the edge steps out so that the helmet, which keeps 20 px, does not cover it. */
export function stepOut(look: PlaceId, radius: number, zoom: number): number {
  if (look === 'now') return 0;
  const ring = ringRadius(radius) * zoom;
  const helmet = fitReach(radius) * zoom * Math.max(1, 20 / (24 * zoom));
  return Math.min(3, Math.max(0, helmet + band(zoom) / 2 + 0.5 - ring));
}

/** The height of a cell of the ring, css px. */
const band = (z: number): number => Math.max(5.2, 2.8 + 2.8 * z);
/** A sign on the edge: `least` px far out, `at1` at the normal zoom, growing with it. */
const grown = (least: number, at1: number, z: number): number => Math.max(least, at1 * (0.55 + 0.45 * z));

/** A piece of a ring as a closed shape. */
function sector(g: Graphics, r0: number, r1: number, a: number, b: number): Graphics {
  return g
    .moveTo(r1 * Math.cos(a), r1 * Math.sin(a))
    .arc(0, 0, r1, a, b)
    .lineTo(r0 * Math.cos(b), r0 * Math.sin(b))
    .arc(0, 0, r0, b, a, true)
    .closePath();
}

const lozenge = (g: Graphics, x: number, y: number, h: number): Graphics => g.poly([x, y - h, x + h, y, x, y + h, x - h, y]);
const square = (x: number, y: number, r: number): Box => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });

/** The cells of a ring, `gap` css px apart, the first at the top. */
function cells(p: Place, r: number, gap: number): { from: number; to: number; full: boolean }[] {
  const each = TURN / p.capacity;
  const d = gap / r / 2;
  return Array.from({ length: p.capacity }, (_v, i) => ({ from: TOP + i * each + d, to: TOP + (i + 1) * each - d, full: i < (p.units ?? 0) }));
}

/** The dark ground the edge stands on, from the body of the city to past the edge. */
function seat(g: Graphics, p: Place, r1: number, pad: number): void {
  const inner = p.radius * p.zoom + 1;
  g.circle(0, 0, (inner + r1 + pad) / 2).stroke({ width: Math.max(1, r1 + pad - inner), color: CUT, alpha: SEAT });
}

/** The middles of a row of `n`, `pitch` apart, a little air after every `group`. */
function row(n: number, pitch: number, group: number, air: number): number[] {
  const at = (j: number): number => j * pitch + Math.floor(j / group) * air;
  const all = at(Math.max(0, n - 1));
  return Array.from({ length: n }, (_v, j) => at(j) - all / 2);
}

/** What a figure takes: EB Garamond 700, digits and a slash. */
const wide = (text: string, size: number): number => [...text].reduce((w, c) => w + (c === '/' ? 0.36 : c === '+' || c === '−' ? 0.56 : 0.48), 0) * size;

/** A figure on its dark ground, its middle at (`x`, `y`). */
function figure(g: Graphics, out: Drawn, text: string, x: number, y: number, o: { size: number; color: number; layer: Layer; warn?: boolean; plate?: boolean }): Box {
  const w = wide(text, o.size);
  const h = o.size;
  const box = { x0: x - w / 2 - 4, y0: y - h / 2, x1: x + w / 2 + 4, y1: y + h / 2 };
  if (o.plate !== false) g.roundRect(box.x0, box.y0, w + 8, h, 3).fill({ color: CUT, alpha: 0.9 });
  if (o.warn === true) g.roundRect(box.x0, box.y0, w + 8, h, 3).stroke({ width: 1.2, color: WARN });
  out.words.push({ text, x: x - w / 2, y, size: o.size, color: o.color, layer: o.layer });
  return box;
}

const FIGURE = 15;
const tone = (p: Place): number => (p.over !== null ? WARN : INK);

// --- The edge -----------------------------------------------------------------------------------------

/**
 * The edge of a place without a ring, in the lines the cities have today: own one firm line, the
 * opponent's two thin ones, nobody's one thin grey one. A province has the thin line of its rank.
 */
function edge(g: Graphics, p: Place, r: number): number {
  const city = p.kind !== 'province';
  const k = Math.min(1.35, Math.max(1, p.zoom));
  const w = (city ? 2.4 : 1.4) * k;
  const out = p.whose === 'enemy' ? r + 0.8 : r;
  seat(g, p, out + w / 2, 1.8);
  if (p.whose === 'own') g.circle(0, 0, r).stroke({ width: w, color: INK });
  else if (p.whose === 'enemy') {
    const t = (city ? 1.3 : 0.9) * k;
    g.circle(0, 0, out).stroke({ width: t, color: INK });
    g.circle(0, 0, out - (city ? 3 : 2.4) * k).stroke({ width: t, color: INK });
  } else g.circle(0, 0, r).stroke({ width: (city ? 1.6 : 1.1) * k, color: NEUTRAL_STROKE });
  return out + w / 2 + 1.8;
}

// --- The signs on the edge ----------------------------------------------------------------------------

/** The points of a city: its number in a laurel. */
function laurel(g: Graphics, out: Drawn, p: Place, r: number): void {
  const R = grown(9.4, 10.6, p.zoom);
  const d = r + R * 0.42;
  const [x, y] = [d * Math.SQRT1_2, -d * Math.SQRT1_2];
  g.circle(x, y, R + 0.6).fill({ color: CUT, alpha: 0.94 });
  for (const side of [-1, 1]) {
    // A twig from the tie at the foot up to the open top, four leaves along it with their tips outside.
    const at = (a: number, q: number): [number, number] => [x + side * q * Math.sin(a), y + q * Math.cos(a)];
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
  g.rect(x - R * 0.2, y + R * 0.68, R * 0.4, R * 0.3).fill(VP);
  out.words.push({ text: String(p.vp), x: x - wide(String(p.vp), R * 1.38) / 2, y: y - R * 0.04, size: R * 1.38, color: VP, layer: 'on' });
  out.signs.push({ sign: 'points', box: square(x, y, R * 1.1) });
}

/** The capital: the star its empty disc shows today, on the edge where the other cities have their points. */
function star(g: Graphics, out: Drawn, p: Place, r: number): void {
  const R = grown(7.4, 8, p.zoom);
  const d = r + 1;
  const [x, y] = [d * Math.SQRT1_2, -d * Math.SQRT1_2];
  g.star(x, y, 5, R + 2.2, (R + 2.6) * 0.5, 0).fill({ color: CUT, alpha: 0.95 });
  g.star(x, y, 5, R, R * 0.42, 0).fill(p.whose === 'nobody' ? NEUTRAL_STROKE : INK);
  out.signs.push({ sign: 'capital', box: square(x, y, R + 1) });
}

/** How the ground treats who defends here: the chevron of today in a shield, on the edge and not on the helmet. */
function shield(g: Graphics, out: Drawn, p: Place, r: number): void {
  const h = grown(7, 7.6, p.zoom);
  const w = h * 0.86;
  const d = r + h * 0.36;
  const [x, y] = [-d * Math.SQRT1_2, -d * Math.SQRT1_2];
  const path = (k: number): Graphics => {
    const [a, b] = [w * k, h * k];
    return g
      .moveTo(x - a, y - b * 0.86)
      .lineTo(x + a, y - b * 0.86)
      .lineTo(x + a, y + b * 0.1)
      .quadraticCurveTo(x + a * 0.86, y + b * 0.68, x, y + b)
      .quadraticCurveTo(x - a * 0.86, y + b * 0.68, x - a, y + b * 0.1)
      .closePath();
  };
  path(1.24).fill({ color: CUT, alpha: 0.92 });
  path(1).fill(DARK_PLATE).stroke({ width: 1.2, color: INK, join: 'round' });
  const up = p.ground > 0 ? 1 : -1;
  const n = Math.min(2, Math.abs(p.ground));
  for (let i = 0; i < n; i++) {
    const cy = y - h * 0.06 + (i - (n - 1) / 2) * h * 0.52;
    g.moveTo(x - w * 0.52, cy + up * h * 0.2)
      .lineTo(x, cy - up * h * 0.24)
      .lineTo(x + w * 0.52, cy + up * h * 0.2);
  }
  g.stroke({ width: h * 0.3, color: up > 0 ? BADGE_UP : BADGE_DOWN, cap: 'butt', join: 'miter' });
  out.signs.push({ sign: 'ground', box: square(x, y, h * 1.1) });
}

/**
 * The units over the capacity: one amber block each in a row outside the edge, at the left. The last one
 * melts until its unit dies; nobody dies yet (the seconds after a capture): the blocks are open.
 */
function surplus(g: Graphics, out: Drawn, p: Place, r1: number): number {
  if (p.over === null) return r1;
  const h = Math.max(5.6, 3 + 2.8 * p.zoom);
  const [a0, a1] = [r1 + 1.8, r1 + 1.8 + h];
  const each = Math.min(1.6 / p.over.n, 11 / a0);
  // Between the shield and the foot of the city.
  const first = Math.min(Math.PI - (each * p.over.n) / 2, Math.PI + 0.36 - each * p.over.n);
  const gap = 1.1 / a0;
  sector(g, a0 - 1.8, a1 + 1.8, first - gap, first + each * p.over.n + gap).fill({ color: CUT, alpha: 0.92 });
  for (let i = 0; i < p.over.n; i++) {
    const [from, to] = [first + i * each + gap, first + (i + 1) * each - gap];
    const last = i === p.over.n - 1;
    if (p.over.left !== null) {
      const end = last ? from + (to - from) * p.over.left : to;
      if (end > from + 1e-3) sector(g, a0, a1, from, end).fill(WARN);
    }
    if (p.over.left === null || last) {
      const t = 0.6 / a0;
      sector(g, a0 + 0.6, a1 - 0.6, from + t, to - t).stroke({ width: 1.2, color: WARN });
    }
  }
  const [low, high] = [first, first + each * p.over.n];
  out.signs.push({ sign: 'over', box: { x0: -a1 - 1.8, y0: a1 * Math.sin(high), x1: a0 * Math.max(Math.cos(low), Math.cos(high)), y1: a1 * Math.sin(low) } });
  return a1 + 1.8;
}

/** A torn link beside the store: cut off from the capital. */
function link(g: Graphics, x: number, y: number, s: number): void {
  const one = (cx: number, cy: number, w: number, color: number): void => {
    const a = -0.6;
    const pts: number[] = [];
    for (let i = 0; i <= 24; i++) {
      const t = (i / 24) * TURN;
      const q = Math.abs(Math.cos(t)) ** 0.6 * Math.sign(Math.cos(t)) * s;
      const v = Math.sin(t) * s * 0.58;
      pts.push(cx + q * Math.cos(a) - v * Math.sin(a), cy + q * Math.sin(a) + v * Math.cos(a));
    }
    g.poly(pts).stroke({ width: w, color, join: 'round' });
  };
  for (const [w, color] of [[4.6, CUT], [1.8, WARN]] as const) {
    one(x - s * 1.12, y + s * 0.78, w, color);
    one(x + s * 1.12, y - s * 0.78, w, color);
  }
  g.moveTo(x - s * 0.55, y - s * 0.95).lineTo(x - s * 0.25, y - s * 0.4);
  g.moveTo(x + s * 0.55, y + s * 0.95).lineTo(x + s * 0.25, y + s * 0.4);
  g.stroke({ width: 1.5, color: WARN });
}

// --- The store ----------------------------------------------------------------------------------------

/**
 * The store as charges in a row: a charge is solid, a place without one is dark in an ivory edge. Units
 * wait for a charge: the first place is amber with the `!` of today inside. Hunger: the charge that goes next is
 * amber and melts, a torn link stands beside it.
 */
function lozenges(g: Graphics, p: Place, mid: number, top: number, out: Drawn): number {
  if (p.stock === null) return top;
  const h = Math.max(5, 2.8 + 2.2 * p.zoom);
  const y = top + h + 2.2;
  const xs = row(p.room, 2 * h + 1.6, 3, p.room > 4 ? 3 : 0).map((x) => x + mid);
  const [a, b] = [xs[0] ?? mid, xs.at(-1) ?? mid];
  // One dark ground for the whole row: its places read as one thing.
  g.poly([a - h - 3.2, y, a, y - h - 3.2, b, y - h - 3.2, b + h + 3.2, y, b, y + h + 3.2, a, y + h + 3.2]).fill({ color: CUT, alpha: SEAT });
  const stock = p.stock;
  const goes = p.hunger === null ? -1 : Math.max(0, stock - 1);
  xs.forEach((x, j) => {
    const full = j < stock;
    if (j === goes) {
      lozenge(g, x, y, h + 0.2).fill(DARK_PLATE).stroke({ width: 1.4, color: WARN, join: 'miter' });
      // It melts from the top down.
      const q = Math.min(1, Math.max(0, p.hunger ?? 0));
      const cut = y + h - 2 * h * q;
      const side = h - Math.abs(cut - y);
      const body = cut <= y ? [x - side, cut, x + side, cut, x + h, y, x, y + h, x - h, y] : [x - side, cut, x + side, cut, x, y + h];
      if (q > 0.02) g.poly(body).fill(WARN);
    } else if (full) lozenge(g, x, y, h + 0.4).fill(p.color);
    else {
      const amber = j === 0 && p.short;
      lozenge(g, x, y, amber ? h + 0.2 : h - 0.6).fill(DARK_PLATE).stroke({ width: amber ? 1.5 : 1.3, color: amber ? WARN : INK, join: 'miter' });
      if (amber) {
        const w = Math.max(1.6, h * 0.3);
        g.rect(x - w / 2, y - h * 0.56, w, h * 0.64).rect(x - w / 2, y + h * 0.3, w, w).fill(WARN);
      }
    }
    out.store.push({ full, box: { x0: x - h, y0: y - h, x1: x + h, y1: y + h } });
  });
  out.signs.push({ sign: 'store', box: { x0: a - h, y0: y - h, x1: b + h, y1: y + h } });
  if (p.hunger !== null) {
    const s = h * 0.86;
    const lx = Math.min(a - h - 4 - s * 2.4, ...out.signs.flatMap((o) => (o.sign === 'room' && o.box.y1 > y - s * 1.6 && o.box.x0 < 0 && o.box.x1 > 0 ? [o.box.x0 - s * 2] : [])));
    link(g, lx, y, s);
    out.signs.push({ sign: 'hunger', box: { x0: lx - s * 2.2, y0: y - s * 1.6, x1: lx + s * 2.2, y1: y + s * 1.6 } });
  }
  return y + h + 3.2;
}

// --- Round 1: the ring, the bar ------------------------------------------------------------------------

function ringCells(pen: Pens, p: Place, r: number, out: Drawn): number {
  const h = band(p.zoom);
  const [r0, r1] = [r - h / 2, r + h / 2];
  const g = pen.room;
  seat(pen.on, p, r1, 1.6);
  // With the setting off a plain edge is left.
  if (p.written < 1) pen.on.circle(0, 0, r).stroke({ width: 2.4, color: INK, alpha: 1 - p.written });
  for (const c of cells(p, r, Math.max(2.4, 2.6 * p.zoom))) {
    if (c.full) sector(g, r0, r1, c.from, c.to).fill(INK);
    else {
      sector(g, r0, r1, c.from, c.to).fill(DARK_PLATE);
      const i = 0.6;
      sector(g, r0 + i, r1 - i, c.from + i / r, c.to - i / r).stroke({ width: 1.2, color: INK });
    }
    out.ring.push({ full: c.full, band: { r0, r1, from: c.from, to: c.to } });
  }
  out.signs.push({ sign: 'ring', box: square(0, 0, 0) });
  return r1 + 1.6;
}

/** E: the cells round the city, and the same written beside them at the lower left. */
function count(pen: Pens, p: Place, r: number, out: Drawn): number {
  const r1 = ringCells(pen, p, r, out);
  const far = surplus(pen.top, out, p, r1);
  if (!((p.units ?? 0) === 0 && p.kind === 'province')) {
    const text = `${String(p.units ?? 0)}/${String(p.capacity)}`;
    // Beside the ring, or beside the units that are too many.
    const y = r * 0.36;
    const x = -Math.sqrt(Math.max(0, far ** 2 - y * y)) - wide(text, FIGURE) / 2 - 1;
    out.signs.push({ sign: 'room', box: figure(pen.room, out, text, x, y, { size: FIGURE, color: tone(p), layer: 'room' }) });
  }
  return lozenges(pen.store, p, 0, r1, out);
}

/** C: the ring is only a wall; the room is a straight bar of cells under the city, the store the row of charges below it. */
function bar(pen: Pens, p: Place, r: number, out: Drawn): number {
  seat(pen.on, p, r, 1.8);
  pen.on.circle(0, 0, r).stroke({ width: 1.3, color: INK });
  const g = pen.room;
  const w = Math.max(5.4, 3.4 + 2 * p.zoom);
  const tall = Math.max(6.6, 4.4 + 2.4 * p.zoom);
  // A wider wall in the middle of a long bar: ten are read as five and five.
  const mid = p.capacity > 5 ? 2.4 : 0;
  const more = p.over === null ? 0 : p.over.n * w + 4;
  const at = (j: number): number => j * w + (j >= p.capacity / 2 ? mid : 0) - (p.capacity * w + mid + more) / 2;
  const y = r + 3.4;
  const end = at(0) + p.capacity * w + mid;
  g.rect(at(0) - 1.8, y - 1.8, end - at(0) + more + 3.6, tall + 3.6).fill({ color: CUT, alpha: SEAT });
  g.rect(at(0), y, end - at(0), tall).fill(INK);
  for (let j = 0; j < p.capacity; j++) {
    const full = j < (p.units ?? 0);
    // The wall between two units is dark, round a free place it is light.
    if (full) g.rect(at(j) + w - 0.6, y, 1.2, tall).fill(CUT);
    else g.rect(at(j) + (j === 0 ? 1.2 : 0.6), y + 1.2, w - (j === 0 ? 1.8 : 1.2) - (j === p.capacity - 1 ? 0.6 : 0), tall - 2.4).fill(DARK_PLATE);
    out.ring.push({ full, box: { x0: at(j), y0: y, x1: at(j) + w, y1: y + tall } });
  }
  out.signs.push({ sign: 'room', box: { x0: at(0) - 1.8, y0: y - 1.8, x1: end + 1.8, y1: y + tall + 1.8 } });
  if (p.over !== null) {
    // The units that are too many stand past the end of the bar, the last one melts.
    for (let i = 0; i < p.over.n; i++) {
      const x = end + 4 + i * w;
      const q = i === p.over.n - 1 ? (p.over.left ?? 0) : p.over.left === null ? 0 : 1;
      if (q > 0) g.rect(x + 0.6, y, (w - 1.2) * q, tall).fill(WARN);
      if (q < 1) g.rect(x + 1.2, y + 0.6, w - 2.4, tall - 1.2).stroke({ width: 1.2, color: WARN });
    }
    out.signs.push({ sign: 'over', box: { x0: end + 4, y0: y, x1: end + 4 + p.over.n * w, y1: y + tall } });
  }
  return lozenges(pen.store, p, 0, r + 1.8 + (tall + 2) * p.written, out);
}

// --- Round 2: no ring -----------------------------------------------------------------------------------

/** The units and the capacity, or the capacity alone where the units are written on the helmet or not known. */
const both = (p: Place): string => `${p.units === null ? (p.span ?? '') : String(p.units)}/${String(p.capacity)}`;
/** All provinces hold the same: only one with units in it says how much. */
const silent = (p: Place): boolean => p.kind === 'province' && (p.units ?? 0) === 0 && p.span === null;
/** What is known of a foreign place is said more quietly. */
const ink = (p: Place): number => (p.over !== null ? WARN : p.whose === 'own' ? INK : p.whose === 'enemy' ? INK : NEUTRAL_STROKE);

/** F: the helmet says 5, the edge goes on with /8 at the lower right: one fraction over the edge. */
function slash(pen: Pens, p: Place, r: number, out: Drawn): number {
  const r1 = edge(pen.on, p, r);
  surplus(pen.top, out, p, r1);
  if (!silent(p)) {
    const text = p.helmet ? `/${String(p.capacity)}` : both(p);
    const w = wide(text, FIGURE);
    const a = 0.62;
    const [x, y] = [r * Math.cos(a) + w / 2 - 1, r * Math.sin(a)];
    out.signs.push({ sign: 'room', box: figure(pen.room, out, text, x, y, { size: FIGURE, color: ink(p), layer: 'room' }) });
  }
  return lozenges(pen.store, p, 0, r1, out);
}

/** G: the whole count stands at the foot of the city, in the edge; the helmet above it has no number. */
function foot(pen: Pens, p: Place, r: number, out: Drawn): number {
  const r1 = edge(pen.on, p, r);
  surplus(pen.top, out, p, r1);
  if (silent(p)) return lozenges(pen.store, p, 0, r1, out);
  const size = FIGURE + 1;
  const y = r1 + 1;
  out.signs.push({ sign: 'room', box: figure(pen.room, out, both(p), 0, y, { size, color: ink(p), layer: 'room' }) });
  return lozenges(pen.store, p, 0, r1 + (size / 2 - 0.4) * p.written, out) + (p.stock === null ? 3 * p.written : 0);
}

/** H: only what is left is written: an open helmet and the number of units that still fit. */
function left(pen: Pens, p: Place, r: number, out: Drawn): number {
  const r1 = edge(pen.on, p, r);
  surplus(pen.top, out, p, r1);
  if (silent(p) && p.whose !== 'own') return lozenges(pen.store, p, 0, r1, out);
  const a = 0.62;
  const [ax, y] = [r * Math.cos(a), r * Math.sin(a)];
  if (p.whose !== 'own') {
    const text = `/${String(p.capacity)}`;
    out.signs.push({ sign: 'room', box: figure(pen.room, out, text, ax + wide(text, FIGURE) / 2 - 1, y, { size: FIGURE, color: ink(p), layer: 'room' }) });
    return lozenges(pen.store, p, 0, r1, out);
  }
  const free = p.capacity - (p.units ?? 0);
  const text = free < 0 ? `−${String(-free)}` : String(free);
  const w = wide(text, FIGURE);
  const g = pen.room;
  const x = ax + 4;
  g.roundRect(x - 8, y - FIGURE / 2, w + 21, FIGURE, 3).fill({ color: CUT, alpha: 0.9 });
  const dome = (): Graphics => g.moveTo(x - 5, y + 3).arc(x, y + 3, 5, Math.PI, 0).closePath();
  if (free > 0) dome().stroke({ width: 1.3, color: ink(p) });
  else dome().fill(ink(p));
  out.words.push({ text, x: x + 7.6, y, size: FIGURE, color: ink(p), layer: 'room' });
  out.signs.push({ sign: 'room', box: { x0: x - 8, y0: y - FIGURE / 2, x1: x + w + 13, y1: y + FIGURE / 2 } });
  return lozenges(pen.store, p, 0, r1, out);
}

const LOOKS: Readonly<Record<Exclude<PlaceId, 'now'>, (pen: Pens, p: Place, r: number, out: Drawn) => number>> = { C: bar, E: count, F: slash, G: foot, H: left };

/** Round 1, a foreign ring: how many places there are, but not that they are free. */
function foreignRing(pen: Pens, p: Place, r: number, out: Drawn): number {
  const w = Math.max(1.8, 1.1 + 1.1 * p.zoom);
  seat(pen.on, p, r + w / 2, 1.6);
  for (const c of cells(p, r, Math.max(2.4, 2.6 * p.zoom))) {
    pen.on.moveTo(r * Math.cos(c.from), r * Math.sin(c.from)).arc(0, 0, r, c.from, c.to).stroke({ width: w, color: INK });
    out.ring.push({ full: false, band: { r0: r - w / 2, r1: r + w / 2, from: c.from, to: c.to } });
  }
  out.signs.push({ sign: 'ring', box: square(0, 0, 0) });
  return lozenges(pen.store, p, 0, r + w / 2 + 1.6, out);
}

/** Draws a place; `null` for the client's own look. */
export function drawPlace(look: PlaceId, pen: Pens, p: Place): Drawn | null {
  if (look === 'now') return null;
  const r = ringRadius(p.radius) * p.zoom + stepOut(look, p.radius, p.zoom);
  const out: Drawn = { ring: [], store: [], words: [], signs: [], edge: r, bottom: 0 };
  const old = look === 'E' || look === 'C';
  const bottom = old && p.whose !== 'own' ? foreignRing(pen, p, r, out) : LOOKS[look](pen, p, r, out);
  const rim = old ? r + band(p.zoom) / 2 : r;
  // An empty capital shows its star on the disc.
  if (p.kind === 'capital') {
    if (p.helmet) star(pen.top, out, p, rim);
  } else if (p.vp > 0) laurel(pen.top, out, p, rim);
  if (p.ground !== 0) shield(pen.top, out, p, rim);
  return { ...out, bottom };
}

/** Where today's cells and charges are (`cityRingSpec`, `warehouseMarksSpec`), for the measurements. */
export function marksNow(p: Place): Drawn {
  const z = p.zoom;
  const r = ringRadius(p.radius) * z;
  const ring = cells({ ...p }, r, 0.16 * r).map((c) => ({ full: c.full, band: { r0: r - 1.9 * z, r1: r + 1.9 * z, from: c.from, to: c.to } }));
  const store = row(p.stock === null ? 0 : p.room, 8.8 * z, 3, p.room > 3 ? 3.5 * z : 0).map((x, j) => ({
    full: j < (p.stock ?? 0),
    box: { x0: x - 2.9 * z, x1: x + 2.9 * z, y0: r + 5.6 * z, y1: r + 11.4 * z },
  }));
  const signs: { sign: Drawn['signs'][number]['sign']; box: Box }[] = [{ sign: 'ring', box: square(0, 0, 0) }];
  const words: Drawn['words'] = [];
  if (store.length > 0) signs.push({ sign: 'store', box: { x0: store[0]?.box.x0 ?? 0, x1: store.at(-1)?.box.x1 ?? 0, y0: r + 5.6 * z, y1: r + 11.4 * z } });
  if (p.vp > 0) {
    const at = vpBadgeAt(p.radius);
    signs.push({ sign: 'points', box: square(at.x * z, at.y * z, 9.25 * z * vpLozengeScale(z)) });
    words.push({ text: String(p.vp), x: at.x * z, y: at.y * z, size: 14.5, color: VP, layer: 'on' });
  }
  if (p.ground !== 0) signs.push({ sign: 'ground', box: square(r * 0.46, -r * 0.42, Math.max(4.5, 5 * z)) });
  if (p.short) signs.push({ sign: 'short', box: square((p.radius + 9) * Math.SQRT1_2 * z, (p.radius + 9) * Math.SQRT1_2 * z, 6.5 * z) });
  return { ring, store, words, signs, edge: r, bottom: r + 13 * z };
}
