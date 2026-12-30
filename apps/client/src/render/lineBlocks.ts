/**
 * What a line-up should not cover (#1077, ui-style 85), as boxes with a weight: the names with the
 * buildings at their ends, the signs on the edges, the other cities, the recruit stacks and the last
 * stretch of the enemy's plans. CSS px of the map. Only what the view and the settings of the player
 * say, not what the pointer or a selection shows for a while: a seek finds the same (#1136). No PixiJS.
 */
import type { MapFile, NodeView, PlayerId, View } from '../protocol.gen.ts';
import { ringRadius } from './cityLayout.ts';
import { ribbonShape, tailStart } from './intentLayout.ts';
import { nodePoint } from './layout.ts';
import type { Block } from './lineGround.ts';
import type { Box } from './lineWait.ts';
import { edgeLines, edgeRadius, laurelAt, plateWidth, shieldAt, starAt } from './placeLayout.ts';
import { FIGURE, FINE_RING, RIBBON_ENGRAVED } from './style.ts';

/** How bad a covered px is. */
const WEIGHT = { ownName: 3, name: 2.2, sign: 3, city: 2, threat: 1.4 } as const;
/** The point of a threat: this much of its ribbon before the target, a box every `step`, half a box, px. */
const THREAT = { length: 75, step: 8, half: 6 } as const;

/** What `CityView` knows of the places. */
export interface PlaceSigns {
  radiusOf(node: number): number;
  /**
   * The name of a place with the buildings `node` has at its ends, and the figure over it, CSS px round
   * its middle at `zoom`, as the settings of the player show them; `fights`: a line-up stands before it;
   * `units`: the own ones there. `null`:
   * nothing stands there.
   */
  fixedNameBox(node: NodeView, zoom: number, fights: boolean, units: number): Box | null;
  /**
   * The recruit stack over the city `node` (#1084), CSS px round its middle at `zoom`: as it stands, and
   * the row it is in a fight, moved aside for an attack by `road`. `null`: it has none.
   */
  fixedStack(
    node: NodeView,
    zoom: number,
    road: number | null,
  ): { readonly full: readonly Box[]; readonly row: readonly Box[] } | null;
}

const round = (x: number, y: number, half: number, w: number): Block => ({
  x0: x - half,
  y0: y - half,
  x1: x + half,
  y1: y + half,
  w,
});

/** The units the player whose view it is has in the place `id`, in a fight or not. */
export function ownAt(view: View, id: number): number {
  let units = 0;
  for (const { location, units: n } of view.groups)
    if (location.kind === 'node' && location.node === id) units += n;
  return units;
}

/** The laurel or the star on the edge of a place, CSS px round its middle; `null`: it has none. */
function signOf(node: MapFile['nodes'][number], radius: number, zoom: number): Box | null {
  if (node.kind === 'province' || (node.capital_of === null && node.vp <= 0)) return null;
  const { x, y, size } = node.capital_of === null ? laurelAt(radius, zoom) : starAt(radius, zoom);
  return { x0: x - size, y0: y - size, x1: x + size, y1: y + size };
}

/** The room of the figure at the foot of a place ("8/8"), whether it shows now or not. */
function figureRoom(province: boolean, radius: number, capacity: number, zoom: number): Box {
  const kind = province ? 'province' : 'city';
  const middle = edgeLines({ kind, side: 'enemy', radius }, zoom).outer + FIGURE.drop;
  const half = plateWidth(`${String(capacity)}/${String(capacity)}`) / 2;
  return {
    x0: -half,
    y0: middle - FIGURE.size / 2,
    x1: half,
    y1: middle + FIGURE.size / 2,
  };
}

/**
 * The room every place keeps for its signs, whatever shows there now, CSS px round its middle: the figure at
 * its foot, the laurel or the star, the shield of the ground (#1160).
 */
export function signRoom(
  place: MapFile['nodes'][number],
  radius: number,
  capacity: number,
  zoom: number,
): Box[] {
  const sign = signOf(place, radius, zoom);
  const { x, y, size } = shieldAt(radius, zoom);
  return [
    figureRoom(place.kind === 'province', radius, capacity, zoom),
    ...(sign === null ? [] : [sign]),
    { x0: x - size, y0: y - size, x1: x + size, y1: y + size },
  ];
}

/**
 * The room of the figure at the foot of a place ("8/8", whether it shows now or not), and with it the
 * laurel or the star, the name and the recruit stack: what a helmet beside the place keeps clear of (#1136). CSS px round
 * its middle; `road`: the one the attack came by.
 */
export function placeSigns(
  map: MapFile,
  zoom: number,
  id: number,
  signs: PlaceSigns,
  view: View,
  road: number | null,
): { readonly figure: Box; readonly all: readonly Box[] } {
  const place = map.nodes[id];
  const node = view.nodes[id];
  const radius = signs.radiusOf(id);
  const figure = figureRoom(place?.kind === 'province', radius, node?.capacity ?? 0, zoom);
  const sign = place === undefined ? null : signOf(place, radius, zoom);
  const name = node === undefined ? null : signs.fixedNameBox(node, zoom, true, ownAt(view, id));
  const stack = node === undefined ? null : signs.fixedStack(node, zoom, road);
  return { figure, all: [figure, sign, name, ...(stack?.row ?? [])].filter((b) => b !== null) };
}

/** The signs of the places round a fight in `own` (`null`: on a road); `road`: the attack came by it. */
export function signBlocks(
  map: MapFile,
  zoom: number,
  own: number | null,
  signs: PlaceSigns,
  view: View,
  road: number | null,
): Block[] {
  const out: Block[] = [];
  const put = (b: Box, x: number, y: number, w: number): void => {
    out.push({ x0: x + b.x0, y0: y + b.y0, x1: x + b.x1, y1: y + b.y1, w });
  };
  for (const node of map.nodes) {
    const x = node.x * zoom;
    const y = node.y * zoom;
    const radius = signs.radiusOf(node.id);
    const mine = node.id === own;
    const seen = view.nodes[node.id];
    const name =
      seen === undefined ? null : signs.fixedNameBox(seen, zoom, mine, ownAt(view, node.id));
    if (name !== null) put(name, x, y, mine ? WEIGHT.ownName : WEIGHT.name);
    const sign = signOf(node, radius, zoom);
    if (sign !== null) put(sign, x, y, WEIGHT.sign);
    const stack = seen === undefined ? null : signs.fixedStack(seen, zoom, mine ? road : null);
    // The stack of the city that fights shrinks to its row, and grows again after the fight.
    for (const b of stack === null ? [] : mine ? [...stack.full, ...stack.row] : stack.full)
      put(b, x, y, WEIGHT.ownName);
    if (!mine) out.push(round(x, y, edgeRadius(radius, zoom) * 0.9, WEIGHT.city));
  }
  return out;
}

/** The points of the enemy's plans, where the arrow tells which city is meant. */
export function threatBlocks(
  map: MapFile,
  me: PlayerId,
  intents: View['intents'],
  radiusOf: (node: number) => number,
  zoom: number,
): Block[] {
  const out: Block[] = [];
  for (const intent of intents) {
    const from = nodePoint(map, intent.origin);
    const to = intent.target === null ? undefined : nodePoint(map, intent.target);
    if (intent.owner === me || intent.target === null || from === undefined || to === undefined)
      continue;
    const gap =
      ringRadius(radiusOf(intent.target)) +
      FINE_RING.r2 +
      RIBBON_ENGRAVED.attack.width / 2 +
      RIBBON_ENGRAVED.attack.foeGap;
    const start = tailStart(from, to, radiusOf(intent.origin));
    const axis = ribbonShape(from, to, [], start, gap, zoom)?.axis ?? [];
    const reach = gap + THREAT.length / zoom;
    axis.slice(1).forEach((q, i) => {
      const p = axis[i];
      if (p === undefined) return;
      const n = Math.max(1, Math.ceil((Math.hypot(q.x - p.x, q.y - p.y) * zoom) / THREAT.step));
      for (let k = 0; k < n; k++) {
        const x = p.x + ((q.x - p.x) * k) / n;
        const y = p.y + ((q.y - p.y) * k) / n;
        if (Math.hypot(x - to.x, y - to.y) < reach)
          out.push(round(x * zoom, y * zoom, THREAT.half, WEIGHT.threat));
      }
    });
  }
  return out;
}
