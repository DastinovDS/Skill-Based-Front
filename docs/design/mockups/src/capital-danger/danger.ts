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

export interface Now {
  readonly stage: Stage;
  /** The tick it began, and what was before. */
  readonly since: number;
  readonly before: Stage;
  readonly beforeSince: number;
}

export class Danger {
  private readonly spans: { stage: Stage; from: number }[] = [];

  constructor(views: readonly View[], map: MapFile, node: number) {
    views.forEach((view, from) => {
      const stage = stageOf(view, map, node);
      if (this.spans.at(-1)?.stage !== stage) this.spans.push({ stage, from });
    });
  }

  at(t: number): Now {
    let i = this.spans.length - 1;
    while (i > 0 && (this.spans[i]?.from ?? 0) > t) i--;
    const [now, old] = [this.spans[i], this.spans[i - 1]];
    return { stage: now?.stage ?? 'calm', since: i === 0 ? -100 : (now?.from ?? 0), before: old?.stage ?? now?.stage ?? 'calm', beforeSince: old?.from ?? -100 };
  }
}
