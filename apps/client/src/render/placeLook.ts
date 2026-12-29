/** What a place shows round it (`PlaceLook`), read from one snapshot. Pure, no rule of the game in it. */
import type { MapNodeFile, NodeView, PlayerId } from '../protocol.gen.ts';
import type { PlaceLook, Surplus } from './placeLayout.ts';
import { knownOfSeen } from './rangeLabel.ts';

/** Who stands in a place of the snapshot. */
export interface PlaceUnits {
  /** The viewer's own units there, in a fight or not. */
  readonly own: number;
  /** A helmet stands in the middle: units of either side, and no fight. */
  readonly helmet: boolean;
  /** A line-up stands before it (#1077). */
  readonly fighting: boolean;
}

/** The times of a full wait, ticks (`RenderRules`): what the two clocks are shares of. */
export interface PlaceClocks {
  readonly attritionTicks: number;
  readonly starveTicks: number;
}

/** The units of a place as far as the player knows: exactly, as a range, or not at all. */
function unitsOf(node: NodeView, me: PlayerId, at: PlaceUnits): Pick<PlaceLook, 'units' | 'span'> {
  if (node.owner === me) return { units: at.own, span: null };
  // In a fight the units of a foreign place are drawn by the fight; own ones there attack it.
  if (at.own > 0 && !at.fighting) return { units: at.own, span: null };
  if (node.seen === null || node.detail === 'fog') return { units: null, span: null };
  const { counts, range } = knownOfSeen(node.seen);
  return { units: at.helmet ? (counts?.units ?? null) : null, span: range };
}

const share = (left: number, whole: number): number =>
  whole > 0 ? Math.min(1, Math.max(0, left / whole)) : 0;

/** Units over the capacity; without a countdown (the safe seconds, a fight) none is being lost. */
function surplusOf(node: NodeView, units: number | null, clocks: PlaceClocks): Surplus | null {
  const n = units === null ? 0 : units - node.capacity;
  if (n <= 0) return null;
  return {
    n,
    left: node.attrition_in === null ? null : share(node.attrition_in, clocks.attritionTicks),
  };
}

export function placeLook(
  place: Pick<MapNodeFile, 'kind' | 'capital_of' | 'vp'>,
  node: NodeView,
  me: PlayerId,
  at: PlaceUnits,
  shown: {
    readonly radius: number;
    /** The colour of a charge of its owner. */
    readonly color: number;
    /** The store as the city shows it (`null`: not known, or none). */
    readonly stock: number | null;
    readonly room: number;
    /** Its units lack a charge and the store is empty (`starvingNodes`). */
    readonly short: boolean;
  },
  clocks: PlaceClocks,
): PlaceLook {
  const known = unitsOf(node, me, at);
  const own = node.owner === me;
  return {
    kind: place.capital_of !== null ? 'capital' : place.kind === 'province' ? 'province' : 'city',
    side: node.owner === null ? 'nobody' : own ? 'own' : 'enemy',
    capacity: node.capacity,
    ...known,
    helmet: at.helmet,
    ...shown,
    // The store of a foreign place is seen only while own units fight for it, and a fight hides it: the
    // name does not make room for a row nobody sees.
    stock: at.fighting && !own ? null : shown.stock,
    fighting: at.fighting,
    vp: place.vp,
    ground: at.helmet ? (node.terrain_mark ?? 0) : 0,
    over: surplusOf(node, known.units, clocks),
    hunger:
      node.starve_in === null || at.fighting ? null : share(node.starve_in, clocks.starveTicks),
  };
}
