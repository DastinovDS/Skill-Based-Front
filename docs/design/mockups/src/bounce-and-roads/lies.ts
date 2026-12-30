/** What the player's own input lays on the roads: the drawings of the client, on ways picked from the film. */
import type { MapFile, SnapshotMsg } from '@client/protocol.gen.ts';
import { EMPTY_OVERLAY, type OverlayState } from '@client/render/interaction.ts';

export type LieId = 'none' | 'reach' | 'order' | 'plan';
export const LIES: readonly { id: LieId; name: string }[] = [
  { id: 'none', name: 'Nothing' },
  { id: 'reach', name: 'Selected group' },
  { id: 'order', name: 'Order' },
  { id: 'plan', name: 'Planned order' },
];

/** A way of up to four roads through own places from the biggest own group that stands in one. */
export function lay(id: LieId, map: MapFile, snap: SnapshotMsg | undefined, me: number): OverlayState | null {
  if (id === 'none' || snap === undefined) return null;
  const { nodes, groups } = snap.view;
  const own = (n: number): boolean => nodes[n]?.owner === me;
  let best: { group: string; path: number[]; score: number; near: number[] } | null = null;
  for (const g of groups) {
    if (g.location.kind !== 'node' || !own(g.location.node)) continue;
    const from = g.location.node;
    const way = new Map<number, number[]>([[from, [from]]]);
    const near: number[] = [];
    for (const [n, path] of way) {
      if (path.length > 4) continue;
      for (const e of map.edges) {
        const to = e.a === n ? e.b : e.b === n ? e.a : null;
        if (to === null || way.has(to) || near.includes(to)) continue;
        if (own(to)) way.set(to, [...path, to]);
        else near.push(to);
      }
    }
    const path = [...way.values()].reduce((a, b) => (b.length > a.length ? b : a));
    const score = path.length * 10 + way.size;
    if (best === null || score > best.score) best = { group: g.id, path, score, near: [...way.keys(), ...near].filter((n) => n !== from) };
  }
  if (best === null) return null;
  const from = best.path[0] as number;
  const to = best.path.at(-1) as number;
  if (id === 'reach')
    return { ...EMPTY_OVERLAY, selection: { kind: 'group', id: best.group }, reach: best.near, eta: { from, node: to, ticks: 184, path: best.path } };
  return { ...EMPTY_OVERLAY, ghosts: [{ from, dest: to, planned: id === 'plan', path: best.path, status: 'accepted' }] };
}
