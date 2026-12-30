/**
 * Where the recruit stack of a city stands (#1084, ui-style 87): one seat per city for the whole match
 * and every zoom, close to its edge. The wished place is above the city; where a road, a sign, a name,
 * another city or the end of the map is in the way, the seat moves along the edge to the nearest free
 * place. Pure, no PixiJS; a function of the map, so both players and a replay find the same one.
 */
import type { MapFile } from '../protocol.gen.ts';
import type { Point } from './camera.ts';
import { ringRadius } from './cityLayout.ts';
import { ribbonShape, tailStart } from './intentLayout.ts';
import { CAPTION, captionKind, captionVisible } from './nameLayout.ts';
import {
  edgeLines,
  edgeRadius,
  footOf,
  laurelAt,
  plateWidth,
  shieldAt,
  starAt,
  storeRow,
  storeSize,
  surplusBlocks,
  type PlaceLook,
} from './placeLayout.ts';
import { footprint, type Box, type Seat } from './recruitLayout.ts';
import { BUILDING, FINE_RING } from './style.ts';

/** Above the city. */
export const WISH = -Math.PI / 2;
/** The zooms a seat has to be free at. */
const ZOOMS = [1.7, 1, 0.6] as const;
const LEANS = [0, -0.5, 0.5, -1, 1] as const;
/** The places tried on each side of the wished one, degrees apart, and the price of a degree. */
const TRY = { steps: 36, by: 5, price: 0.35, lean: 2 } as const;
/**
 * What a covered thing costs: a point of a road or of an order's way, a px of a sign or a name, a px
 * beyond the map. A fight is short: its small row may stand over a road, not over a name.
 */
const PRICE = {
  full: { road: 40, sign: 3, name: 2, order: 1.5, over: 12, out: 3 },
  small: { road: 0.6, sign: 0.4, name: 1.5, order: 0, over: 0, out: 1.5 },
} as const;
/** How far a helmet keeps from the points of a road and of an order, px. */
const CLEAR = { road: { full: 3, small: 1 }, order: 4 } as const;

/** What the seats are looked for around: the bodies and the names as they are drawn. */
export interface Ground {
  readonly map: MapFile;
  readonly radiusOf: (node: number) => number;
  /** The width of a name, CSS px. */
  readonly nameWidth: (node: number) => number;
}

interface Around {
  readonly roads: Point[];
  readonly orders: Point[];
  /** Where the blocks of units too many stand: seldom, and never while the city takes more. */
  readonly over: Point[];
  readonly signs: Box[];
  readonly names: Box[];
  /** The map, from the middle of the city. */
  readonly map: Box;
}

const covered = (a: Box, b: Box): number => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
};
const near = (b: Box, p: Point, pad: number): boolean =>
  p.x > b.x0 - pad && p.x < b.x1 + pad && p.y > b.y0 - pad && p.y < b.y1 + pad;
const round = (x: number, y: number, r: number): Box => ({
  x0: x - r,
  y0: y - r,
  x1: x + r,
  y1: y + r,
});

/** A place with everything under it that it can have. */
const lookOf = (kind: PlaceLook['kind'], radius: number): PlaceLook => ({
  kind,
  side: 'own',
  radius,
  capacity: 10,
  units: 10,
  span: null,
  helmet: true,
  color: 0,
  stock: 0,
  room: kind === 'capital' ? 6 : kind === 'city' ? 3 : 1,
  short: false,
  vp: 0,
  ground: 0,
  over: null,
  hunger: null,
  fighting: false,
});

/** What stands round the city `id` at a zoom, CSS px from its middle. */
function around({ map, radiusOf, nameWidth }: Ground, id: number, z: number): Around | null {
  const at = map.nodes[id];
  if (at === undefined) return null;
  const r = radiusOf(id);
  const out: Around = {
    roads: [],
    orders: [],
    over: [],
    signs: [],
    names: [],
    map: {
      x0: -at.x * z,
      y0: -at.y * z,
      x1: (map.meta.width - at.x) * z,
      y1: (map.meta.height - at.y) * z,
    },
  };
  const edge = edgeRadius(r, z);
  for (const e of map.edges) {
    if (e.a !== id && e.b !== id) continue;
    const far = map.nodes[e.a === id ? e.b : e.a];
    if (far === undefined) continue;
    const a = Math.atan2(far.y - at.y, far.x - at.x);
    for (let d = edge; d < edge + 110; d += 4)
      out.roads.push({ x: Math.cos(a) * d, y: Math.sin(a) * d });
    const gap = ringRadius(r) + FINE_RING.r2 + 3;
    const axis = ribbonShape(far, at, [], tailStart(far, at, radiusOf(far.id)), gap, z)?.axis ?? [];
    axis.slice(1).forEach((q, i) => {
      const p = axis[i];
      if (p === undefined) return;
      const n = Math.max(1, Math.ceil((Math.hypot(q.x - p.x, q.y - p.y) * z) / 6));
      for (let k = 0; k < n; k++) {
        const x = p.x + ((q.x - p.x) * k) / n - at.x;
        const y = p.y + ((q.y - p.y) * k) / n - at.y;
        out.orders.push({ x: x * z, y: y * z });
      }
    });
  }
  const shield = shieldAt(r, z);
  out.signs.push(round(shield.x, shield.y, shield.size));
  const sign = at.capital_of !== null ? starAt(r, z) : at.vp > 0 ? laurelAt(r, z) : null;
  if (sign !== null) out.signs.push(round(sign.x, sign.y, sign.size));
  const { outer } = edgeLines({ kind: 'city', side: 'own', radius: r }, z);
  const many = surplusBlocks(outer, { n: 3, left: null }, z, plateWidth('13/10'));
  for (let a = many.from; a <= many.to; a += 0.1)
    out.over.push({ x: Math.cos(a) * many.r1, y: Math.sin(a) * many.r1 });
  for (const node of map.nodes) {
    const [x, y] = [(node.x - at.x) * z, (node.y - at.y) * z];
    if (Math.abs(x) > 260 || Math.abs(y) > 200) continue;
    const kind =
      node.kind === 'province' ? 'province' : node.capital_of === null ? 'city' : 'capital';
    const look = lookOf(kind, radiusOf(node.id));
    const caption = captionKind(node.kind);
    const [low, deep] = [footOf(look, z, 0).bottom, footOf(look, z, 1).bottom];
    if (captionVisible(caption, z)) {
      const w = nameWidth(node.id) / 2 + (kind === 'province' ? 0 : BUILDING.size + BUILDING.gap);
      const height = CAPTION.gapPx + 1.3 * CAPTION[caption].fontSize;
      out.names.push({ x0: x - w, x1: x + w, y0: y + low, y1: y + deep + height });
    }
    if (node.id !== id) {
      out.signs.push(round(x, y, edgeLines(look, z).outer));
      continue;
    }
    const h = storeSize(z);
    const half = Math.max(plateWidth('10/10') / 2, (storeRow(look.room, h).pop() ?? 0) + h);
    out.signs.push({ x0: -half, x1: half, y0: edge, y1: deep });
  }
  return out;
}

/** What the boxes of a stack cover, priced. */
function price(boxes: readonly Box[], a: Around, what: 'full' | 'small'): number {
  const P = PRICE[what];
  let sum = 0;
  for (const b of boxes) {
    for (const p of a.roads) if (near(b, p, CLEAR.road[what])) sum += P.road;
    if (P.order > 0) for (const p of a.orders) if (near(b, p, CLEAR.order)) sum += P.order;
    if (P.over > 0) for (const p of a.over) if (near(b, p, 0)) sum += P.over;
    for (const o of a.signs) sum += covered(b, o) * P.sign;
    for (const o of a.names) sum += covered(b, o) * P.name;
    sum += ((b.x1 - b.x0) * (b.y1 - b.y0) - covered(b, a.map)) * P.out;
  }
  return sum;
}

/** The seat of the stack of the city `id`. */
export function findSeat(ground: Ground, id: number): Seat {
  const radius = ground.radiusOf(id);
  const rounds = ZOOMS.flatMap((zoom) => {
    const a = around(ground, id, zoom);
    const { outer } = edgeLines({ kind: 'city', side: 'own', radius }, zoom);
    return a === null ? [] : [{ zoom, a, outer }];
  });
  const cost = (seat: Seat, what: 'full' | 'small'): number =>
    rounds.reduce((s, q) => s + price(footprint(seat, q.outer, q.zoom)[what], q.a, what), 0);
  let best: { seat: Seat; cost: number } | null = null;
  for (let k = 0; k <= 2 * TRY.steps; k++) {
    const off = (k % 2 === 0 ? 1 : -1) * Math.ceil(k / 2) * TRY.by;
    const moved = Math.abs(off) * TRY.price;
    if (best !== null && moved >= best.cost) break;
    const angle = WISH + (off * Math.PI) / 180;
    const full = moved + cost({ angle, lean: 0 }, 'full');
    if (best !== null && full >= best.cost) continue;
    for (const lean of LEANS) {
      const seat = { angle, lean };
      const all = full + cost(seat, 'small') + Math.abs(lean) * TRY.lean;
      if (best === null || all < best.cost - 1e-9) best = { seat, cost: all };
    }
  }
  return best?.seat ?? { angle: WISH, lean: 0 };
}
