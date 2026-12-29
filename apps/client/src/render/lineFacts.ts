/**
 * What one snapshot says about the fights, by player (#1077): the same shape for a match (own groups,
 * the opponent only as numbers and figures on the roads), for a replay seen by one side and for its full
 * view (the groups of both). Pure; nothing is worked out here that the view does not carry.
 */
import type { EventMsg, MapFile, PlayerId, SnapshotMsg } from '../protocol.gen.ts';
import { EDGE_LENGTH } from '../net/interpolate.ts';

/** A value per player id. */
export type ByPlayer<T> = [T, T];
export const PLAYERS: readonly PlayerId[] = [0, 1];
export const foeOf = (player: PlayerId): PlayerId => (player === 0 ? 1 : 0);

/** A place on a road: thousandths from the end `a`. */
export interface OnRoad {
  readonly edge: number;
  readonly pos: number;
}

/** A group the snapshot names. */
export interface GroupFact {
  readonly id: string;
  readonly owner: PlayerId;
  readonly units: number;
  readonly charged: number;
  /** Where it is on a road, and whether it came onto it from the end `b`; `null`: in a node. */
  readonly road: (OnRoad & { readonly fromB: boolean }) | null;
}

/** An enemy figure on a road. */
export interface FigureFact extends OnRoad {
  readonly id: string;
  readonly towardB: boolean;
  readonly units: number | null;
  readonly charged: number | null;
}

type WireFight = SnapshotMsg['view']['fights'][number];

export interface FightFact {
  readonly wire: WireFight;
  readonly units: ByPlayer<number>;
  readonly charged: ByPlayer<number>;
  /** The groups of each side by id; `null`: the snapshot gives only the numbers of that side. */
  readonly ids: ByPlayer<readonly string[] | null>;
}

export interface Facts {
  readonly tick: number;
  readonly snapshot: SnapshotMsg;
  readonly groups: ReadonlyMap<string, GroupFact>;
  readonly figures: ReadonlyMap<string, FigureFact>;
  readonly fights: ReadonlyMap<string, FightFact>;
}

/** A round of a fight: a `fight_round` event, or the `last_round` of the view when the event is gone. */
export interface RoundFact {
  readonly tick: number;
  readonly shots: ByPlayer<number>;
  readonly virtual: ByPlayer<number>;
  readonly spent: ByPlayer<number>;
  readonly losses: ByPlayer<number>;
  readonly burned: ByPlayer<number>;
}

export function factsOf(
  snapshot: SnapshotMsg,
  map: MapFile,
  me: PlayerId,
  ownerOf: (group: string) => PlayerId,
): Facts {
  const { view } = snapshot;
  const groups = new Map<string, GroupFact>();
  for (const g of view.groups) {
    const at = g.location;
    let road: GroupFact['road'] = null;
    if (at.kind === 'edge') {
      const fromB = map.edges[at.edge]?.a !== at.from_node;
      road = { edge: at.edge, pos: fromB ? EDGE_LENGTH - at.progress : at.progress, fromB };
    }
    groups.set(g.id, { id: g.id, owner: ownerOf(g.id), units: g.units, charged: g.charged, road });
  }
  const figures = new Map<string, FigureFact>();
  for (const edge of view.edges) {
    for (const g of edge.enemy_groups) {
      figures.set(g.id, {
        id: g.id,
        edge: edge.id,
        pos: g.pos,
        towardB: g.toward_b,
        units: g.units,
        charged: g.charged,
      });
    }
  }
  const fights = new Map<string, FightFact>();
  for (const wire of view.fights) {
    const units: ByPlayer<number> = [0, 0];
    const charged: ByPlayer<number> = [0, 0];
    const ids: ByPlayer<string[]> = [[], []];
    for (const id of wire.groups) {
      const g = groups.get(id);
      if (g === undefined) continue;
      units[g.owner] += g.units;
      charged[g.owner] += g.charged;
      ids[g.owner].push(id);
    }
    const foe = foeOf(me);
    const named = ids[foe].length > 0;
    if (!named) {
      units[foe] = wire.enemy_units;
      charged[foe] = wire.enemy_charged;
    }
    fights.set(wire.id, {
      wire,
      units,
      charged,
      ids: me === 0 ? [ids[0], named ? ids[1] : null] : [named ? ids[0] : null, ids[1]],
    });
  }
  return { tick: snapshot.tick, snapshot, groups, figures, fights };
}

const num = (data: EventMsg['data'], key: string): number => {
  const v = data[key];
  return typeof v === 'number' ? v : 0;
};
const pair = (data: EventMsg['data'], key: string): ByPlayer<number> => [
  num(data, `${key}_0`),
  num(data, `${key}_1`),
];

export function roundOfEvent(event: EventMsg): RoundFact {
  const { data } = event;
  return {
    tick: event.tick,
    shots: pair(data, 'shots'),
    virtual: pair(data, 'virtual'),
    spent: pair(data, 'spent'),
    losses: pair(data, 'losses'),
    burned: pair(data, 'burned'),
  };
}
