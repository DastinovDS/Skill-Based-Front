/**
 * What the own capital is in (#1089, ui-style 89): the one answer the sign on the map, its band at the
 * edge of the screen, the alert strip and the signs of the other cities read. Only what the player is
 * sent goes in; nothing is said of how a fight will end.
 *
 * | What the player sees | Danger |
 * |---|---|
 * | a fight in the capital, as long as it is in `view.fights` | `fighting` |
 * | an enemy figure on a road to the capital, walking to it | `coming` |
 * | a planned enemy order at the capital, for as long as the order stands | `coming` |
 * | a fight on a road that ends at the capital | `coming` |
 * | anything else, an enemy that only stands next to it too | `none` |
 *
 * A replay that shows both sides has no enemy figures: the enemy's groups stand among `view.groups`, and
 * `owners` (`RenderFrame.owners`) says whose they are.
 */
import type { MapEdgeFile as MapEdge, MapFile, PlayerId, View } from '../protocol.gen.ts';

export type CapitalDanger = 'none' | 'coming' | 'fighting';

/** The own capital: a node of the map; `null`: the map gives the player none. */
export function capitalNode(map: MapFile, me: PlayerId): number | null {
  return map.nodes.find((n) => n.capital_of === me)?.id ?? null;
}

const roadsOf = (map: MapFile, node: number): MapEdge[] =>
  map.edges.filter((e) => e.a === node || e.b === node);

type Owners = ReadonlyMap<string, PlayerId> | undefined;

/** An enemy in sight walks this road to `node`, or the enemy is met on it. */
function comesBy(view: View, road: MapEdge, node: number, me: PlayerId, owners: Owners): boolean {
  if (view.fights.some((f) => f.edge === road.id)) return true;
  const figures = view.edges[road.id]?.enemy_groups ?? [];
  if (figures.some((g) => g.toward_b === (road.b === node))) return true;
  return (
    owners !== undefined &&
    view.groups.some(
      ({ id, location, order }) =>
        (owners.get(id) ?? me) !== me &&
        location.kind === 'edge' &&
        location.edge === road.id &&
        order?.path[0] === node,
    )
  );
}

export function capitalDanger(
  view: View,
  map: MapFile,
  me: PlayerId,
  owners?: Owners,
): CapitalDanger {
  const node = capitalNode(map, me);
  if (node === null || view.nodes[node]?.owner !== me) return 'none';
  if (view.fights.some((f) => f.node === node)) return 'fighting';
  if (view.intents.some((i) => i.owner !== me && i.target === node)) return 'coming';
  return roadsOf(map, node).some((road) => comesBy(view, road, node, me, owners))
    ? 'coming'
    : 'none';
}

/**
 * Where the danger comes from, by node id: the far ends of the roads to the capital the enemy is on, and
 * the places its planned orders start at (they need not be neighbours).
 */
export function dangerFrom(view: View, map: MapFile, me: PlayerId, owners?: Owners): number[] {
  const node = capitalNode(map, me);
  if (node === null) return [];
  const from = new Set<number>();
  for (const road of roadsOf(map, node))
    if (comesBy(view, road, node, me, owners)) from.add(road.a === node ? road.b : road.a);
  for (const i of view.intents) if (i.owner !== me && i.target === node) from.add(i.origin);
  return [...from].sort((a, b) => a - b);
}
