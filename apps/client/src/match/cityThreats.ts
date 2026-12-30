/**
 * What happens at the own cities, for the signs at the screen edge (ui-style 94, #1100): one threat a
 * city, from the snapshots and nothing else, so only what the player may know goes in (the fights
 * they see, the public intents of DEC-04, the owners). The client judges no outcome.
 *
 * - `fight`: a fight in the city, as long as it is in `view.fights`.
 * - `plan`: a planned order of the enemy aims at it, as long as it stands in `view.intents`.
 * - `taken`: the enemy took it less than `TAKEN_S` ago.
 *
 * Cities only: provinces have no sign, the capital has its own (#1089).
 */
import type { MapFile, PlayerId, SnapshotMsg } from '../protocol.gen.ts';

export type CityThreatKind = 'fight' | 'plan' | 'taken';

/** The most urgent first (the owner's order). */
export const THREAT_RANK: Readonly<Record<CityThreatKind, number>> = {
  fight: 0,
  plan: 1,
  taken: 2,
};

/** So long a city taken by the enemy keeps its sign, seconds of the match. */
export const TAKEN_S = 6;

export interface CityThreat {
  readonly node: number;
  readonly kind: CityThreatKind;
  /** The tick it began, and the time on the clock of the page, ms: its movements run by that. */
  readonly from: number;
  readonly at: number;
  /** The tick the trouble of the city began: a plan, its fight and the capture are one trouble. */
  readonly since: number;
  /** What it was before; `null`: nothing. */
  readonly before: CityThreatKind | null;
  /** The planned order its arrow stands for, and the way (radians) from the city to where it starts. */
  readonly plan: string | null;
  readonly way: number;
}

/** The danger of the city grew when this threat began: a call for attention (motion.md, section 4). */
export function grew(threat: CityThreat): boolean {
  return threat.before === null || THREAT_RANK[threat.kind] < THREAT_RANK[threat.before];
}

type Aim = SnapshotMsg['view']['intents'][number];

/** Plain data (no `$state`): the signs read it every frame. */
export class CityThreats {
  #threats: ReadonlyMap<number, CityThreat> = new Map();
  /** The own cities of the last snapshot; `null`: there is none to compare with. */
  #own: ReadonlySet<number> | null = null;
  readonly #cities: MapFile['nodes'];
  readonly #listeners = new Set<() => void>();

  constructor(
    private readonly me: PlayerId,
    private readonly map: Pick<MapFile, 'nodes'>,
    private readonly tickHz: number,
  ) {
    this.#cities = map.nodes.filter((n) => n.kind !== 'province' && n.kind !== 'capital');
  }

  /** The threats of the last snapshot, by city. */
  get current(): readonly CityThreat[] {
    return [...this.#threats.values()];
  }

  /** `listener` runs when there is a threat after a snapshot; returns the way to stop it. */
  listen(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** `at`: when it came, on the clock of the page, ms. */
  onSnapshot(snapshot: SnapshotMsg, at: number = performance.now()): void {
    const { nodes, fights, intents } = snapshot.view;
    const fought = new Set(fights.map((f) => f.node));
    const aims = new Map<number, Aim[]>();
    for (const intent of intents) {
      if (intent.owner === this.me || intent.target === null) continue;
      aims.set(intent.target, [...(aims.get(intent.target) ?? []), intent]);
    }
    const next = new Map<number, CityThreat>();
    const own = new Set<number>();
    for (const city of this.#cities) {
      const owner = nodes[city.id]?.owner ?? null;
      const was = this.#threats.get(city.id);
      const mine = owner === this.me;
      if (mine) own.add(city.id);
      const plan = mine ? this.#plan(aims.get(city.id) ?? [], was) : undefined;
      let kind: CityThreatKind | null = null;
      if (mine && fought.has(city.id)) kind = 'fight';
      else if (plan !== undefined) kind = 'plan';
      else if (!mine && owner !== null && this.#taken(city.id, was, snapshot.tick)) kind = 'taken';
      if (kind === null) continue;
      const aim =
        plan === undefined || plan.id === was?.plan
          ? { plan: was?.plan ?? null, way: was?.way ?? 0 }
          : { plan: plan.id, way: this.#way(city.id, plan.origin) };
      next.set(
        city.id,
        was?.kind === kind
          ? { ...was, ...aim }
          : {
              node: city.id,
              kind,
              from: snapshot.tick,
              at,
              since: was?.since ?? snapshot.tick,
              before: was?.kind ?? null,
              ...aim,
            },
      );
    }
    this.#threats = next;
    this.#own = own;
    if (next.size > 0) for (const listener of this.#listeners) listener();
  }

  /** The order a sign shows stays the one it shows; without it the oldest. */
  #plan(aims: readonly Aim[], was: CityThreat | undefined): Aim | undefined {
    return (
      aims.find((a) => a.id === was?.plan) ??
      [...aims].sort((a, b) => a.created_tick - b.created_tick || (a.id < b.id ? -1 : 1))[0]
    );
  }

  /** Lost since the last snapshot, or a while ago. */
  #taken(node: number, was: CityThreat | undefined, tick: number): boolean {
    if (was?.kind === 'taken') return tick < was.from + TAKEN_S * this.tickHz;
    return this.#own?.has(node) === true;
  }

  #way(city: number, origin: number): number {
    const [to, from] = [this.map.nodes[city], this.map.nodes[origin]];
    return to === undefined || from === undefined ? 0 : Math.atan2(from.y - to.y, from.x - to.x);
  }

  /**
   * The snapshots broke off (a reconnect, a resync). What goes on afterwards has not begun anew, so the
   * threats are kept to compare with; a city lost meanwhile gets no sign, nobody knows when it fell.
   */
  reset(): void {
    this.#own = null;
  }
}
