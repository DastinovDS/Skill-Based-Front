/**
 * The scenes `signs` and `signs_reach` of the dev screen (#1107, ui-style 93): what stands round a
 * place, every state on one part of the pool map `crossroads`. `signs`: a full city, one with units
 * too many (the last block melts) and one in its safe seconds, a place whose units lack a charge, one
 * cut off, barracks at work, the opponent next door with a range and a known count, the fog.
 * `signs_reach`: the same places at rest with two groups selected, so the figure of the room stands
 * where one of them can go. Made from `provincesSnapshot`: the numbers only have to be plausible.
 */
import type { GroupView, MapFile, NodeView, ReachMsg, SnapshotMsg } from '../protocol.gen.ts';
import type { ScenePins } from './groupScene.ts';
import { PROVINCES_TICK, provincesSnapshot } from './provincesScene.ts';

const id = (n: number) => (0x8000 + n).toString(16).padStart(16, '0');

const garrison = (node: number, units: number, charged: number): GroupView => ({
  id: id(node),
  units,
  charged,
  mode: 'attack',
  location: { kind: 'node', node },
  order: null,
});

/** The snapshot of `provinces` with some places changed and the own groups replaced. */
function moment(
  map: MapFile,
  places: Readonly<Record<number, Partial<NodeView>>>,
  groups: readonly GroupView[],
): SnapshotMsg {
  const base = provincesSnapshot(map);
  const nodes = base.view.nodes.map((n) => ({ ...n, terrain_mark: null, ...places[n.id] }));
  // The supply flow is on (the `!` of a store that lacks a charge belongs to it).
  const me = { ...base.view.me, leaf_shift: 0, leaf_shift_max: 0 };
  return { ...base, view: { ...base.view, me, nodes, groups: [...groups] } };
}

const enemySeen = (
  units: number | null,
  range: readonly [number, number] | null,
): Partial<NodeView> => ({
  owner: 1,
  detail: units === null ? 'range' : 'exact',
  seen: {
    tick: PROVINCES_TICK,
    level: units === null ? 'range' : 'exact',
    enemy_modes: ['attack'],
    enemy_units: units,
    enemy_charged: units,
    enemy_range: range === null ? null : { low: range[0], high: range[1] },
  },
});

export function signsSnapshot(map: MapFile): SnapshotMsg {
  return moment(
    map,
    {
      // Nexus: two units too many, the next one goes in 1.2 s.
      0: { attrition_in: 12, terrain_mark: 1 },
      // Lindenwood: barracks and a factory at rest, an empty city.
      1: { has_barracks: true, factory: true },
      // Flank: cut off, its charge goes in 4 s.
      2: { starve_in: 40, warehouse: 1, warehouse_cap: 1 },
      // Freehold: its units lack a charge and the store is empty.
      6: { warehouse: 0, terrain_mark: -2 },
      // Middle Court: full, and it recruits.
      7: { has_barracks: true, recruit_queue: 2, recruit_progress: 20, terrain_mark: -1 },
      10: enemySeen(null, [3, 5]),
      11: enemySeen(2, null),
      // Crossways: taken a moment ago with a group too big for it: the safe seconds.
      12: { owner: 0, grace_left: 30 },
      16: enemySeen(8, null),
    },
    [
      garrison(0, 12, 9),
      garrison(2, 2, 1),
      garrison(6, 3, 1),
      garrison(7, 8, 6),
      garrison(12, 5, 5),
    ],
  );
}

export function signsReachSnapshot(map: MapFile): SnapshotMsg {
  return moment(
    map,
    {
      1: { has_barracks: true },
      7: { has_barracks: true, terrain_mark: -1 },
      10: enemySeen(null, [3, 5]),
      11: enemySeen(2, null),
    },
    [garrison(0, 4, 4), garrison(6, 3, 3), garrison(7, 5, 5)],
  );
}

const reach = (
  from: number,
  whole: readonly (readonly [number, ...number[]])[],
  part: readonly (readonly [number, number])[],
): ReachMsg => ({
  type: 'reach',
  group: id(from),
  tick: PROVINCES_TICK,
  nodes: whole.map((path, i) => {
    const last = path.at(-1) ?? path[0];
    return { node: last, ticks: 60 + 10 * i, path: [from, path[0], ...path.slice(1)] };
  }),
  split: part.map(([node, units]) => ({ node, units, ticks: 90, path: [from, node] })),
});

/** Middle Court and Freehold are selected together; the provinces hold less than either group. */
export const SIGNS_REACH_PINS: ScenePins = {
  picks: [id(7), id(6)],
  reach: [
    reach(
      7,
      [[0], [6]],
      [
        [2, 3],
        [11, 3],
        [12, 3],
      ],
    ),
    reach(6, [[1], [2], [10], [11], [2, 7]], []),
  ],
};
