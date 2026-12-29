/**
 * What the own capital is in, tick by tick, from what player 0 is sent (`PlayerView`) and nothing else.
 *
 * - `fight`: a fight in the capital, as long as it is in `view.fights`.
 * - `coming`: an enemy planned order aims at it; an enemy figure in sight walks to it on one of its roads;
 *   a fight on one of its roads.
 * - `calm`: anything else, an enemy that only stands beside it included.
 */
import type { MapFile, SnapshotMsg } from '@client/protocol.gen.ts';

export type Stage = 'calm' | 'coming' | 'fight';
type View = SnapshotMsg['view'];

export function stageOf(view: View, map: MapFile, node: number): Stage {
  if (view.nodes[node]?.owner !== 0) return 'calm';
  if (view.fights.some((f) => f.node === node)) return 'fight';
  const roads = map.edges.filter((e) => e.a === node || e.b === node);
  const walksIn = roads.some((e) => view.edges[e.id]?.enemy_groups.some((g) => g.toward_b === (e.b === node)) === true);
  const met = view.fights.some((f) => roads.some((e) => e.id === f.edge));
  if (walksIn || met || view.intents.some((i) => i.owner !== 0 && i.target === node)) return 'coming';
  return 'calm';
}

/** The ways (radians, from the capital) by which the enemy comes to it now: the roads its line-ups stand across. */
export function waysOf(view: View, map: MapFile, node: number): number[] {
  const city = map.nodes[node];
  if (city === undefined || stageOf(view, map, node) === 'calm') return [];
  const way = (id: number): number => Math.atan2((map.nodes[id]?.y ?? 0) - city.y, (map.nodes[id]?.x ?? 0) - city.x);
  const roads = map.edges.filter((e) => e.a === node || e.b === node);
  const far = (e: (typeof roads)[number]): number => (e.a === node ? e.b : e.a);
  const out = roads.filter((e) => view.edges[e.id]?.enemy_groups.some((g) => g.toward_b === (e.b === node)) === true || view.fights.some((f) => f.edge === e.id)).map((e) => way(far(e)));
  for (const i of view.intents) if (i.owner !== 0 && i.target === node) out.push(way(i.origin));
  return out;
}

/** The fight is on, but nobody was seen on the way: they came from a neighbour of theirs. */
function guessOf(view: View, map: MapFile, node: number): number[] {
  const city = map.nodes[node];
  if (city === undefined || !view.fights.some((f) => f.node === node)) return [];
  return map.edges.flatMap((e) => {
    const far = e.a === node ? e.b : e.b === node ? e.a : null;
    const at = far === null ? undefined : map.nodes[far];
    return at === undefined || far === null || view.nodes[far]?.owner !== 1 ? [] : [Math.atan2(at.y - city.y, at.x - city.x)];
  });
}

export interface Now {
  readonly stage: Stage;
  /** The tick it began, and what was before. */
  readonly since: number;
  readonly before: Stage;
  readonly beforeSince: number;
}

export class Danger {
  private readonly spans: { stage: Stage; from: number }[] = [];
  /** The ways the enemy has come by since the danger began, from the tick each new one was seen. */
  private readonly ways: { from: number; ways: readonly number[]; first: boolean }[] = [{ from: -100, ways: [], first: true }];

  constructor(views: readonly View[], map: MapFile, node: number) {
    let over = true;
    views.forEach((view, from) => {
      const stage = stageOf(view, map, node);
      if (this.spans.at(-1)?.stage !== stage) this.spans.push({ stage, from });
      if (stage === 'calm') {
        // They stay known until the sign has faded.
        over = true;
        return;
      }
      const known = over ? [] : (this.ways.at(-1)?.ways ?? []);
      const seen = waysOf(view, map, node);
      const fresh = (seen.length + known.length > 0 ? seen : guessOf(view, map, node)).filter((w) => !known.some((k) => Math.abs(k - w) < 0.01));
      if (over || fresh.length > 0) this.ways.push({ from, ways: [...known, ...fresh], first: over });
      over = false;
    });
  }

  at(t: number): Now {
    let i = this.spans.length - 1;
    while (i > 0 && (this.spans[i]?.from ?? 0) > t) i--;
    const [now, old] = [this.spans[i], this.spans[i - 1]];
    return { stage: now?.stage ?? 'calm', since: i === 0 ? -100 : (now?.from ?? 0), before: old?.stage ?? now?.stage ?? 'calm', beforeSince: old?.from ?? -100 };
  }
  waysAt(t: number): { ways: readonly number[]; since: number; before: readonly number[] | null } {
    let i = this.ways.length - 1;
    while (i > 0 && (this.ways[i]?.from ?? 0) > t) i--;
    const [now, old] = [this.ways[i], this.ways[i - 1]];
    // The seal comes with the danger; it moves only when a new way is added to others.
    const moved = now !== undefined && !now.first && old !== undefined;
    return { ways: now?.ways ?? [], since: now?.from ?? -100, before: moved ? old.ways : null };
  }
}
