/**
 * The ring with the room of a city and its store, in the looks of the mockup. Everything is drawn in css px
 * round the middle of the city, so both keep a least size on the screen when the map is far away, as the
 * helmets, the names and the VP lozenge do already. `marks` tells what stands where, for the measurements.
 */
import type { Graphics } from 'pixi.js';
import { fitReach, ringRadius } from '@client/render/cityLayout.ts';
import { CASING, CUT, DARK_PLATE, INK } from '@client/render/style.ts';

/** `now`: the client's ring and store. */
export type PlaceId = 'now' | 'A' | 'B' | 'C' | 'D' | 'E';

export interface Place {
  /** The body of the city, world units. */
  readonly radius: number;
  readonly capacity: number;
  /** Own units standing there; the opponent's are not known as cells. */
  readonly units: number;
  readonly own: boolean;
  readonly color: number;
  /** Charges in the store and its places; `null`: not known. */
  readonly stock: number | null;
  readonly room: number;
  /** A warning ring stands round the city: the store keeps clear of it. */
  readonly warned: boolean;
  readonly zoom: number;
}

/** One place of a ring (a band of the circle) or of a store (a box), css px from the middle of the city. */
export interface Mark {
  readonly full: boolean;
  readonly band?: { readonly r0: number; readonly r1: number; readonly from: number; readonly to: number };
  readonly box?: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number };
}

export interface Drawn {
  readonly ring: Mark[];
  readonly store: Mark[];
  /** Figures to write: the look with numbers. */
  readonly words: { readonly text: string; readonly x: number; readonly y: number; readonly on: 'ring' | 'store' }[];
  /** Where the signs end under the city, css px. */
  readonly bottom: number;
}

const TOP = -Math.PI / 2;
const TURN = 2 * Math.PI;

/** How far the ring steps out so that the helmet, which keeps 20 px, does not cover it. */
export function stepOut(look: PlaceId, radius: number, zoom: number): number {
  if (look === 'now') return 0;
  const ring = ringRadius(radius) * zoom;
  const helmet = fitReach(radius) * zoom * Math.max(1, 20 / (24 * zoom));
  return Math.min(3, Math.max(0, helmet + band(zoom) / 2 + 0.5 - ring));
}

/** The height of a cell of the ring, css px. */
const band = (z: number): number => Math.max(5.2, 2.8 + 2.8 * z);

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

/** The cells of a ring, `gap` css px apart, the first at the top. */
function cells(p: Place, r: number, gap: number): { from: number; to: number; full: boolean }[] {
  const each = TURN / p.capacity;
  const d = gap / r / 2;
  return Array.from({ length: p.capacity }, (_v, i) => ({ from: TOP + i * each + d, to: TOP + (i + 1) * each - d, full: i < p.units }));
}

/** The dark ground the ring stands on, from the body of the city to past the cells. */
function seat(g: Graphics, p: Place, r1: number, pad: number): void {
  const inner = p.radius * p.zoom + 1;
  g.circle(0, 0, (inner + r1 + pad) / 2).stroke({ width: Math.max(1, r1 + pad - inner), color: CUT, alpha: 0.86 });
}

/** The middles of a row of `n`, `pitch` apart, a little air after every `group`. */
function row(n: number, pitch: number, group: number, air: number): number[] {
  const at = (j: number): number => j * pitch + Math.floor(j / group) * air;
  const all = at(Math.max(0, n - 1));
  return Array.from({ length: n }, (_v, j) => at(j) - all / 2);
}

interface Pens {
  readonly ring: Graphics;
  readonly store: Graphics;
}

/** Where the store may begin: under the ring, and under the warning round it. */
const under = (p: Place, r1: number): number => (p.warned ? Math.max(r1, (ringRadius(p.radius) + 11) * p.zoom + 3) : r1);

/** The store as charges in a row: a place without one is dark in an ivory edge as strong as that of a charge. */
function lozenges(g: Graphics, p: Place, top: number, out: Mark[]): number {
  if (p.stock === null) return top;
  const h = Math.max(5, 2.8 + 2.2 * p.zoom);
  const y = top + h + 2.2;
  const xs = row(p.room, 2 * h + 1.6, 3, p.room > 4 ? 3 : 0);
  const [a, b] = [xs[0] ?? 0, xs.at(-1) ?? 0];
  // One dark ground for the whole row: its places read as one thing.
  g.poly([a - h - 3.2, y, a, y - h - 3.2, b, y - h - 3.2, b + h + 3.2, y, b, y + h + 3.2, a, y + h + 3.2]).fill({ color: CUT, alpha: 0.86 });
  const stock = p.stock;
  xs.forEach((x, j) => {
    const full = j < stock;
    // A charge is all colour, a place without one is an edge round the dark: the edge alone never tells them apart.
    if (full) lozenge(g, x, y, h + 0.4).fill(p.color);
    else lozenge(g, x, y, h - 0.6).fill(DARK_PLATE).stroke({ width: 1.3, color: INK, join: 'miter' });
    out.push({ full, box: { x0: x - h, y0: y - h, x1: x + h, y1: y + h } });
  });
  return y + h + 3.2;
}

/** A: the same cells and charges, with a least size, a dark ground of their own and an empty middle. */
function firm(pen: Pens, p: Place, r: number, out: Drawn): number {
  const h = band(p.zoom);
  const [r0, r1] = [r - h / 2, r + h / 2];
  seat(pen.ring, p, r1, 1.6);
  for (const c of cells(p, r, Math.max(2.4, 2.6 * p.zoom))) {
    if (c.full) sector(pen.ring, r0, r1, c.from, c.to).fill(INK);
    else {
      sector(pen.ring, r0, r1, c.from, c.to).fill(DARK_PLATE);
      const i = 0.6;
      sector(pen.ring, r0 + i, r1 - i, c.from + i / r, c.to - i / r).stroke({ width: 1.2, color: INK });
    }
    out.ring.push({ full: c.full, band: { r0, r1, from: c.from, to: c.to } });
  }
  return lozenges(pen.store, p, under(p, r1 + 1.6), out.store);
}

/** B: a channel with compartments; what is there lies in it in the player's colour, the rest is open. */
function channel(pen: Pens, p: Place, r: number, out: Drawn): number {
  const h = band(p.zoom) + 1.4;
  const [r0, r1] = [r - h / 2, r + h / 2];
  const g = pen.ring;
  seat(g, p, r1, 1.6);
  g.circle(0, 0, r).stroke({ width: h, color: DARK_PLATE });
  const list = cells(p, r, 0);
  const pad = 1.9 / r;
  for (const c of list) {
    if (c.full) sector(g, r0 + 1.7, r1 - 1.7, c.from + pad, c.to - pad).fill(p.color);
    out.ring.push({ full: c.full, band: { r0, r1, from: c.from + pad, to: c.to - pad } });
  }
  for (const c of list) g.moveTo(r0 * Math.cos(c.from), r0 * Math.sin(c.from)).lineTo(r1 * Math.cos(c.from), r1 * Math.sin(c.from));
  g.stroke({ width: 1.3, color: INK });
  g.circle(0, 0, r1 - 0.6).stroke({ width: 1.3, color: INK });
  g.circle(0, 0, r0 + 0.5).stroke({ width: 1, color: INK });
  if (p.stock === null) return r1 + 1.6;
  const s = pen.store;
  const side = Math.max(9.4, 5.4 + 4 * p.zoom);
  const w = side * p.room;
  const y = under(p, r1 + 3.6);
  s.rect(-w / 2 - 1.6, y - 1.6, w + 3.2, side + 3.2).fill({ color: CUT, alpha: 0.86 });
  s.rect(-w / 2, y, w, side).fill(DARK_PLATE);
  for (let j = 0; j < p.room; j++) {
    const x = -w / 2 + j * side;
    const full = j < p.stock;
    if (full) s.rect(x + 1.9, y + 1.9, side - 3.8, side - 3.8).fill(p.color);
    if (j > 0) s.moveTo(x, y).lineTo(x, y + side).stroke({ width: 1.3, color: INK });
    out.store.push({ full, box: { x0: x, y0: y, x1: x + side, y1: y + side } });
  }
  s.rect(-w / 2, y, w, side).stroke({ width: 1.3, color: INK, alignment: 0.5 });
  return y + side + 1.6;
}

/** C: the ring is only a wall; the room is a straight bar of cells under the city, the store the row of charges below it. */
function bar(pen: Pens, p: Place, r: number, out: Drawn): number {
  const g = pen.ring;
  seat(g, p, r, 1.8);
  g.circle(0, 0, r).stroke({ width: 1.3, color: INK });
  const w = Math.max(5.4, 3.4 + 2 * p.zoom);
  const tall = Math.max(6.6, 4.4 + 2.4 * p.zoom);
  // A wider wall in the middle of a long bar: ten are read as five and five.
  const mid = p.capacity > 5 ? 2.4 : 0;
  const at = (j: number): number => j * w + (j >= p.capacity / 2 ? mid : 0) - (p.capacity * w + mid) / 2;
  const y = under(p, r + 3.4);
  g.rect(at(0) - 1.8, y - 1.8, p.capacity * w + mid + 3.6, tall + 3.6).fill({ color: CUT, alpha: 0.86 });
  g.rect(at(0), y, p.capacity * w + mid, tall).fill(INK);
  for (let j = 0; j < p.capacity; j++) {
    const full = j < p.units;
    // The wall between two units is dark, round a free place it is light.
    if (full) g.rect(at(j) + w - 0.6, y, 1.2, tall).fill(CUT);
    else g.rect(at(j) + (j === 0 ? 1.2 : 0.6), y + 1.2, w - (j === 0 ? 1.8 : 1.2) - (j === p.capacity - 1 ? 0.6 : 0), tall - 2.4).fill(DARK_PLATE);
    out.ring.push({ full, box: { x0: at(j), y0: y, x1: at(j) + w, y1: y + tall } });
  }
  return lozenges(pen.store, p, y + tall + 0.4, out.store);
}

/** D: the room and the store are written as figures; the ring is one bar round the city. */
function figures(pen: Pens, p: Place, r: number, out: Drawn): number {
  const h = band(p.zoom);
  const [r0, r1] = [r - h / 2, r + h / 2];
  const g = pen.ring;
  seat(g, p, r1, 1.6);
  g.circle(0, 0, r).stroke({ width: h, color: DARK_PLATE });
  g.circle(0, 0, r1 - 0.5).stroke({ width: 1.1, color: INK });
  g.circle(0, 0, r0 + 0.5).stroke({ width: 1.1, color: INK });
  const share = Math.min(1, p.units / p.capacity);
  if (share > 0) sector(g, r0, r1, TOP, TOP + TURN * share - 1e-3).fill(INK);
  let y = under(p, r1 + 3.4);
  const free = String(Math.max(0, p.capacity - p.units));
  const store = p.stock === null ? null : `${String(p.stock)}/${String(p.room)}`;
  const tall = 15;
  const left = 13 + 7.4 * free.length;
  const right = store === null ? 0 : 14 + 20;
  const all = left + right + 6;
  const x0 = -all / 2;
  g.rect(x0, y, left + (store === null ? 6 : 3), tall).fill({ color: CUT, alpha: 0.9 });
  // An open dome: room for so many more.
  const [cx, cy] = [x0 + 8, y + tall / 2 + 2.6];
  g.moveTo(cx - 4.8, cy).arc(cx, cy, 4.8, Math.PI, 0).closePath().stroke({ width: 1.2, color: INK });
  out.words.push({ text: free, x: cx + 7, y: y + tall / 2, on: 'ring' });
  if (store !== null) {
    const s = pen.store;
    const sx = x0 + left + 3;
    s.rect(sx, y, right + 3, tall).fill({ color: CUT, alpha: 0.9 });
    lozenge(s, sx + 7, y + tall / 2, 4.8).fill((p.stock ?? 0) > 0 ? p.color : DARK_PLATE);
    lozenge(s, sx + 7, y + tall / 2, 4.3).stroke({ width: 1.2, color: INK });
    out.words.push({ text: store, x: sx + 14.5, y: y + tall / 2, on: 'store' });
  }
  y += tall;
  return y;
}

/**
 * E: A, and the units of the places there are written beside the ring at its lower left. An empty province
 * says nothing: all provinces hold the same.
 */
function count(pen: Pens, p: Place, r: number, out: Drawn): number {
  const bottom = firm(pen, p, r, out);
  if (p.units === 0 && p.capacity <= 3) return bottom;
  const text = `${String(p.units)}/${String(p.capacity)}`;
  const w = 7.2 * text.length - 1;
  // Beside the ring, on its dark ground: it covers no cell and no charge.
  const y = r * 0.36;
  const edge = p.warned ? (ringRadius(p.radius) + 12) * p.zoom + 4 : r + band(p.zoom) / 2;
  const x = -Math.sqrt(edge ** 2 - y * y) - w / 2 - 1;
  pen.ring.roundRect(x - w / 2 - 2.5, y - 7.5, w + 6, 15, 3).fill({ color: CUT, alpha: 0.86 });
  out.words.push({ text, x: x - w / 2, y, on: 'ring' });
  return bottom;
}

/** A foreign ring, in every look: how many places there are, but not that they are free: nobody tells the player that. */
function foreign(pen: Pens, p: Place, r: number, out: Drawn): number {
  const wide = Math.max(1.8, 1.1 + 1.1 * p.zoom);
  seat(pen.ring, p, r + wide / 2, 1.6);
  for (const c of cells(p, r, Math.max(2.4, 2.6 * p.zoom))) {
    pen.ring.moveTo(r * Math.cos(c.from), r * Math.sin(c.from)).arc(0, 0, r, c.from, c.to).stroke({ width: wide, color: INK });
    out.ring.push({ full: false, band: { r0: r - wide / 2, r1: r + wide / 2, from: c.from, to: c.to } });
  }
  return lozenges(pen.store, p, under(p, r + wide / 2 + 1.6), out.store);
}

const LOOKS: Readonly<Record<Exclude<PlaceId, 'now'>, (pen: Pens, p: Place, r: number, out: Drawn) => number>> = { A: firm, B: channel, C: bar, D: figures, E: count };

/** Draws the ring and the store of a city; `null` for the client's own look. */
export function drawPlace(look: PlaceId, pen: Pens, p: Place): Drawn | null {
  if (look === 'now') return null;
  const out: Drawn = { ring: [], store: [], words: [], bottom: 0 };
  const r = ringRadius(p.radius) * p.zoom + stepOut(look, p.radius, p.zoom);
  return { ...out, bottom: (p.own ? LOOKS[look] : foreign)(pen, p, r, out) };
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
  return { ring, store, words: [], bottom: r + 13 * z };
}

/** What is left of a ring that is held back: the wall of the city. */
export function drawWall(g: Graphics, p: Place, look: PlaceId): void {
  const r = ringRadius(p.radius) * p.zoom + stepOut(look, p.radius, p.zoom);
  g.circle(0, 0, r).stroke({ width: 3, color: CASING, alpha: 0.7 });
  g.circle(0, 0, r).stroke({ width: 1, color: INK, alpha: 0.6 });
}
