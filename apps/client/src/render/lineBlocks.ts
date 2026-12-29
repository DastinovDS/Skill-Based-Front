/**
 * What a line-up should not cover (#1077, ui-style 85), as boxes with a weight: the names with the
 * buildings at their ends, the signs on the edges, the other cities, a selected barracks on its
 * foundation and the last stretch of the enemy's plans. CSS px of the map. No PixiJS.
 */
import type { MapFile, PlayerId, View } from '../protocol.gen.ts';
import { ringRadius } from './cityLayout.ts';
import { ribbonShape, tailStart } from './intentLayout.ts';
import { nodePoint } from './layout.ts';
import type { Block } from './lineGround.ts';
import { edgeRadius, laurelAt, starAt } from './placeLayout.ts';
import { FINE_RING, RIBBON_ENGRAVED } from './style.ts';

/** How bad a covered px is. */
const WEIGHT = { ownName: 3, name: 2.2, sign: 3, city: 2, threat: 1.4 } as const;
/** The point of a threat: this much of its ribbon before the target, a box every `step`, half a box, px. */
const THREAT = { length: 75, step: 8, half: 6 } as const;

interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** What `CityView` knows of the places. */
export interface PlaceSigns {
  radiusOf(node: number): number;
  /** The name of a place with its buildings, CSS px of the map; `null`: none is shown. */
  nameBox(node: number): Box | null;
  /** The barracks on its foundation, world units. */
  pieceBoxes(): readonly Box[];
}

const round = (x: number, y: number, half: number, w: number): Block => ({
  x0: x - half,
  y0: y - half,
  x1: x + half,
  y1: y + half,
  w,
});

/** The signs of the places round a fight in `own` (`null`: on a road). */
export function signBlocks(
  map: MapFile,
  zoom: number,
  own: number | null,
  signs: PlaceSigns,
): Block[] {
  const out: Block[] = [];
  for (const node of map.nodes) {
    const x = node.x * zoom;
    const y = node.y * zoom;
    const radius = signs.radiusOf(node.id);
    const mine = node.id === own;
    const name = signs.nameBox(node.id);
    if (name !== null) out.push({ ...name, w: mine ? WEIGHT.ownName : WEIGHT.name });
    const sign =
      node.kind === 'province'
        ? null
        : node.capital_of !== null
          ? starAt(radius, zoom)
          : node.vp > 0
            ? laurelAt(radius, zoom)
            : null;
    if (sign !== null) out.push(round(x + sign.x, y + sign.y, sign.size, WEIGHT.sign));
    if (!mine) out.push(round(x, y, edgeRadius(radius, zoom) * 0.9, WEIGHT.city));
  }
  for (const b of signs.pieceBoxes())
    out.push({
      x0: b.x0 * zoom,
      y0: b.y0 * zoom,
      x1: b.x1 * zoom,
      y1: b.y1 * zoom,
      w: WEIGHT.ownName,
    });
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
