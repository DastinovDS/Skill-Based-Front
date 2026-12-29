/**
 * What happens at the own cities, tick by tick, from what player 0 is sent (`PlayerView`, the events) and
 * nothing else. The capital is left out: it has its own sign (#1089). Provinces are left out: the signs
 * speak of cities.
 *
 * - `fight`: a fight in the city, as long as it is in `view.fights`.
 * - `plan`: an enemy planned order aims at it, as long as it stands in `view.intents`.
 * - `taken`: the enemy took it less than six seconds ago.
 */
import { incomingNodes, threatOfEvent } from '@client/match/threats.ts';
import type { MapFile } from '@client/protocol.gen.ts';
import type { Film } from '../fight-line-up/engine.ts';

export type Kind = 'fight' | 'plan' | 'taken';
/** The most urgent first (the owner's order). */
export const RANK: Readonly<Record<Kind, number>> = { fight: 0, plan: 1, taken: 2 };
const TAKEN_TICKS = 60;

export interface Threat {
  readonly node: number;
  readonly kind: Kind;
  /** The ticks it lasts, `to` not included. */
  readonly from: number;
  readonly to: number;
  /** What it was the tick before; `null`: nothing. */
  readonly before: Kind | null;
  /** The way (radians, from the city) the plan comes by. */
  readonly way: number;
  /** Own units stand in the city. */
  readonly held: boolean;
}

export class Threats {
  readonly list: Threat[] = [];

  constructor(film: Film, map: MapFile) {
    const taken = new Map<number, number>();
    for (const e of film.events) {
      const at = e.tick - film.start;
      const t = threatOfEvent(e, 0, (n) => film.snaps[Math.max(0, at - 1)]?.view.nodes[n]?.owner);
      if (t?.kind === 'captured') taken.set(t.node, at);
    }
    for (const city of map.nodes) {
      if (city.kind === 'province' || city.kind === 'capital') continue;
      let open: { kind: Kind; from: number; before: Kind | null; way: number; held: boolean } | null = null;
      film.snaps.forEach(({ view }, i) => {
        const own = view.nodes[city.id]?.owner === 0;
        const since = taken.get(city.id);
        const plan = own ? view.intents.find((x) => x.owner !== 0 && x.target === city.id) : undefined;
        const kind: Kind | null =
          own && view.fights.some((f) => f.node === city.id)
            ? 'fight'
            : own && incomingNodes({ view } as never, 0).includes(city.id)
              ? 'plan'
              : since !== undefined && !own && i >= since && i < since + TAKEN_TICKS
                ? 'taken'
                : null;
        if (kind === open?.kind || (kind === null && open === null)) return;
        if (open !== null) this.list.push({ node: city.id, ...open, to: i });
        const from = plan === undefined ? undefined : map.nodes[plan.origin];
        open =
          kind === null
            ? null
            : {
                kind,
                from: i,
                before: open?.kind ?? null,
                way: from === undefined ? 0 : Math.atan2(from.y - city.y, from.x - city.x),
                held: view.groups.some((g) => g.location.kind === 'node' && g.location.node === city.id),
              };
      });
      const last = open as { kind: Kind; from: number; before: Kind | null; way: number; held: boolean } | null;
      if (last !== null) this.list.push({ node: city.id, ...last, to: film.snaps.length });
    }
  }

  at(t: number): Threat[] {
    return this.list.filter((x) => t >= x.from && t < x.to);
  }
}
