/**
 * "They are coming for your city" (ui-style U7) from a snapshot. Only what the player may know
 * goes in: the public intents of planned orders (DEC-04, DEC-17: an intent shows where it starts
 * and where it aims, never the size or the path) and the owners of cities, which are public. The
 * client decides nothing about the fight to come. An intent stands while the plan waits and after it
 * has left, and does not say which: nothing here does either.
 */
import type { PlayerId, SnapshotMsg } from '../protocol.gen.ts';

/** Enemy planned orders aimed at one of my cities. */
export interface IncomingAlert {
  readonly kind: 'incoming';
  /** My city they aim at. */
  readonly node: number;
  /** How many enemy planned orders aim at it. */
  readonly count: number;
}

/**
 * Incoming attacks in `snapshot` for player `me`: enemy intents `planned_move` whose target is a
 * city of mine, by city id.
 */
export function incomingAlerts(snapshot: SnapshotMsg, me: PlayerId): IncomingAlert[] {
  const per = new Map<number, number>();
  for (const intent of snapshot.view.intents) {
    if (intent.owner === me || intent.target === null) continue;
    if (snapshot.view.nodes[intent.target]?.owner !== me) continue;
    per.set(intent.target, (per.get(intent.target) ?? 0) + 1);
  }
  return [...per]
    .map(([node, count]): IncomingAlert => ({ kind: 'incoming', node, count }))
    .sort((a, b) => a.node - b.node);
}
