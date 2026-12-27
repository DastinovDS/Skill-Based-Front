/**
 * Where the stack of a city stands: one seat per city for the whole match and for every zoom, close to
 * the capacity ring. The wished place is above the city or beside it; where a road, the VP lozenge, a name
 * or another city is in the way, the seat moves along the ring to the nearest free place.
 */
import type { MapFile } from '@client/protocol.gen.ts';
import { cityRadius, ringRadius, vpBadgeAt } from '@client/render/cityLayout.ts';
import { ribbonShape, tailStart } from '@client/render/intentLayout.ts';
import { captionTop } from '@client/render/nameLayout.ts';
import { FINE_RING, PROVINCE, vpLozengeScale } from '@client/render/style.ts';
import type { PlaceId } from './now.ts';

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface Seat {
  /** The direction from the middle of the city, radians, y down. */
  readonly angle: number;
  /** How far the seat has moved from the wished place, degrees. */
  readonly moved: number;
  /** In a fight the row stands to one side of the seat: -1 (left, or up at a side) to 1, clear of the signs. */
  readonly lean: number;
  /** What it still covers at the worst zoom. */
  readonly cost: number;
}

export interface Seats {
  readonly of: ReadonlyMap<number, Seat>;
}

/** The boxes of a stack of three at a seat, css px from the middle of the city: in full, and shrunk for a fight. */
export type Footprint = (angle: number, ring: number, zoom: number, lean: number) => { readonly full: readonly Box[]; readonly small: readonly Box[] };

export const WISH: Readonly<Record<PlaceId, number>> = { above: -Math.PI / 2, beside: Math.PI };
/** The zooms a seat has to be free at. */
const ZOOMS = [1.7, 1, 0.6] as const;
/** The units a place holds under `mvp-7`. */
export const CAPACITY = { capital: 10, city_large: 8, city_medium: 6, city_small: 4, province: 3 } as const;

export type NameSize = (text: string) => { readonly width: number; readonly height: number };

/** The ring of a place under `mvp-7`, world units. */
export const ringOf = (kind: keyof typeof CAPACITY): number => ringRadius(kind === 'province' ? PROVINCE.radius : cityRadius(CAPACITY[kind]));

const over = (a: Box, b: Box): number => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
};
const round = (x: number, y: number, r: number): Box => ({ x0: x - r, y0: y - r, x1: x + r, y1: y + r });

interface Around {
  readonly roads: { x: number; y: number }[];
  readonly boxes: Box[];
  readonly names: Box[];
  readonly orders: { x: number; y: number }[];
}

/** What stands round a city at a zoom, css px from its middle. */
function around(map: MapFile, id: number, z: number, size: NameSize): Around {
  const at = map.nodes[id] as MapFile['nodes'][number];
  const r = ringOf(at.kind);
  const out: Around = { roads: [], boxes: [], names: [], orders: [] };
  for (const e of map.edges) {
    if (e.a !== id && e.b !== id) continue;
    const far = map.nodes[e.a === id ? e.b : e.a];
    if (far === undefined) continue;
    const a = Math.atan2(far.y - at.y, far.x - at.x);
    for (let d = r * z; d < r * z + 110; d += 4) out.roads.push({ x: Math.cos(a) * d, y: Math.sin(a) * d });
    const gap = r + FINE_RING.r2 + 3;
    const axis = ribbonShape(far, at, [], tailStart(far, at, ringOf(far.kind) - 7), gap, z)?.axis ?? [];
    for (let i = 1; i < axis.length; i++) {
      const [p, q] = [axis[i - 1], axis[i]];
      if (p === undefined || q === undefined) continue;
      const n = Math.max(1, Math.ceil((Math.hypot(q.x - p.x, q.y - p.y) * z) / 6));
      for (let k = 0; k < n; k++) out.orders.push({ x: (p.x + ((q.x - p.x) * k) / n - at.x) * z, y: (p.y + ((q.y - p.y) * k) / n - at.y) * z });
    }
  }
  if (at.vp > 0 && at.kind !== 'province') {
    const v = vpBadgeAt(r - 7);
    out.boxes.push(round(v.x * z, v.y * z, 11 * z * vpLozengeScale(z)));
  }
  // The store and the name under the city, with its two buildings.
  for (const n of map.nodes) {
    const [x, y] = [(n.x - at.x) * z, (n.y - at.y) * z];
    if (Math.abs(x) > 260 || Math.abs(y) > 200) continue;
    const s = size(n.name);
    const city = n.kind !== 'province';
    const w = s.width / 2 + (city ? 24 : 0);
    const top = y + captionTop(city ? 'city' : 'province', ringOf(n.kind) - 7) * z;
    if (z >= (city ? 0.45 : 0.7)) out.names.push({ x0: x - w, x1: x + w, y0: top + 1, y1: top + s.height + 2 });
    if (n.id === id) out.boxes.push({ x0: -24 * z, x1: 24 * z, y0: r * z, y1: top });
    else out.boxes.push(round(x, y, (ringOf(n.kind) + 3) * z));
  }
  return out;
}

const near = (b: Box, p: { x: number; y: number }, pad: number): boolean => p.x > b.x0 - pad && p.x < b.x1 + pad && p.y > b.y0 - pad && p.y < b.y1 + pad;

export interface Meets {
  readonly road: boolean;
  readonly sign: boolean;
  readonly name: boolean;
  readonly order: boolean;
}

function meets(boxes: readonly Box[], a: Around): Meets {
  return {
    road: a.roads.some((p) => boxes.some((b) => near(b, p, 3))),
    sign: a.boxes.some((o) => boxes.some((b) => over(b, o) > 2)),
    name: a.names.some((o) => boxes.some((b) => over(b, o) > 2)),
    order: a.orders.some((p) => boxes.some((b) => near(b, p, 6))),
  };
}

function price({ full, small }: ReturnType<Footprint>, a: Around): number {
  let sum = 0;
  for (const p of a.roads) for (const b of full) if (near(b, p, 3)) sum += 40;
  for (const o of a.boxes) for (const b of full) sum += over(b, o) * 3;
  for (const o of a.names) for (const b of full) sum += over(b, o) * 2;
  // An order comes and goes; the stack only leaves its way when that costs little.
  for (const p of a.orders) for (const b of full) if (near(b, p, 4)) sum += 1.5;
  return sum + priceSmall(small, a);
}

/** A fight is short: the shrunk stack may stand over a road, but not over a name or a sign. */
function priceSmall(small: readonly Box[], a: Around): number {
  let sum = 0;
  for (const p of a.roads) for (const b of small) if (near(b, p, 1)) sum += 0.6;
  for (const o of [...a.boxes, ...a.names]) for (const b of small) sum += over(b, o) * 0.4;
  return sum;
}
const LEANS = [0, -0.5, 0.5, -1, 1] as const;

/** The seats of every city of a map, and what they meet at each zoom (`report`). */
export function findSeats(map: MapFile, wish: PlaceId, print: Footprint, size: NameSize): Seats & { report: { id: number; name: string; seat: Seat; free: Meets; wished: Meets; fight: Meets }[] } {
  const of = new Map<number, Seat>();
  const report: { id: number; name: string; seat: Seat; free: Meets; wished: Meets; fight: Meets }[] = [];
  for (const n of map.nodes) {
    if (n.kind === 'province') continue;
    const r = ringOf(n.kind);
    const rounds = ZOOMS.map((z) => ({ z, a: around(map, n.id, z, size) }));
    let best: Seat | null = null;
    for (let k = 0; k <= 72; k++) {
      const d = (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * 5;
      const angle = WISH[wish] + (d * Math.PI) / 180;
      const lean = LEANS.map((x) => ({ x, c: rounds.reduce((s, q) => s + priceSmall(print(angle, r * q.z, q.z, x).small, q.a), 0) + Math.abs(x) * 2 })).reduce((x, y) => (y.c < x.c ? y : x)).x;
      const cost = rounds.reduce((s, q) => s + price(print(angle, r * q.z, q.z, lean), q.a), 0);
      const total = cost + Math.abs(d) * 0.35;
      if (best === null || total < best.cost + Math.abs(best.moved) * 0.35 - 1e-9) best = { angle, moved: d, lean, cost };
    }
    const seat = best as Seat;
    of.set(n.id, seat);
    const all = (angle: number, what: 'full' | 'small', lean = 0): Meets =>
      rounds
        .map((q) => meets(print(angle, r * q.z, q.z, lean)[what], q.a))
        .reduce((x, y) => ({ road: x.road || y.road, sign: x.sign || y.sign, name: x.name || y.name, order: x.order || y.order }));
    report.push({ id: n.id, name: n.name, seat, free: all(seat.angle, 'full'), wished: all(WISH[wish], 'full'), fight: all(seat.angle, 'small', seat.lean) });
  }
  return { of, report };
}
