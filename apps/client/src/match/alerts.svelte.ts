/**
 * The list of alerts of the match (ui-style U7). Package C creates it and fills it with "they are
 * coming for your city"; package D draws the stack (and adds the overflow alerts). One field,
 * replaced as a whole once per snapshot (AGENTS.md 7.2), like `HudState.current`.
 *
 * Only what the player may know goes in: the public intents of planned orders (DEC-04, DEC-17: an
 * intent shows where it starts and where it aims, never the size or the path) and the owners of
 * cities, which are public. The client decides nothing about the fight to come.
 */
import type { MapFile, PlayerId, RulesetPublic, SnapshotMsg } from '../protocol.gen.ts';
import { capitalDanger, capitalNode, type CapitalDanger } from './capitalDanger.ts';
import { incomingAlerts, type IncomingAlert } from './incoming.ts';
import { overflowAlerts, type OverflowAlert } from './overflow.ts';

/** A recruit that stayed home for want of the CP of its walk (`rally_walk_no_cp`, #930). */
export interface StayAlert {
  /** Order of arrival: keys the strip. */
  readonly seq: number;
  /** The city it stays in and the rally point it did not reach. */
  readonly node: number;
  readonly target: number | null;
}

/** The own capital while it is in danger (#1089). */
export interface CapitalAlert {
  readonly node: number;
  readonly danger: Exclude<CapitalDanger, 'none'>;
}

/** How long the strip of a recruit that stayed home hangs, ms (the mockup's 3.5 s). */
export const STAY_MS = 3500;

export class AlertState {
  /** Newest information of the last snapshot; replaced, never mutated. */
  current = $state.raw<readonly IncomingAlert[]>([]);

  /** The own capital in danger; `null`: it is not (#1089). */
  capital = $state.raw<CapitalAlert | null>(null);

  /** Own cities over their capacity (ui-style 12), the soonest loss first. */
  overflow = $state.raw<readonly OverflowAlert[]>([]);

  /** Recruits that just stayed home for want of CP (#930): each strip hangs `STAY_MS`. */
  stays = $state.raw<readonly StayAlert[]>([]);

  /** Own cities with a fight, the oldest first: `Space` goes there; no strip names them (#1100). */
  #fights: readonly number[] = [];

  /** Ticks per second, to show a countdown in seconds. */
  readonly tickHz: number;

  readonly #me: PlayerId;
  readonly #map: MapFile;
  readonly #home: number | null;
  readonly #attritionTicks: number;
  readonly #provinces: readonly number[];
  #cursor = -1;
  #staySeq = 0;
  #stayTimers: ReturnType<typeof setTimeout>[] = [];

  constructor(me: PlayerId, rules: Pick<RulesetPublic, 'tick_hz' | 'capacity'>, map: MapFile) {
    this.#me = me;
    this.#map = map;
    this.#home = capitalNode(map, me);
    this.#provinces = map.nodes.filter((n) => n.kind === 'province').map((n) => n.id);
    this.#attritionTicks = rules.capacity.attrition_ticks;
    this.tickHz = rules.tick_hz;
  }

  onSnapshot(snapshot: SnapshotMsg): void {
    this.current = incomingAlerts(snapshot, this.#me);
    this.#watchCapital(capitalDanger(snapshot.view, this.#map, this.#me));
    this.overflow = overflowAlerts(snapshot, this.#me, this.#attritionTicks);
    this.#fights = [...snapshot.view.fights]
      .sort((a, b) => a.start_tick - b.start_tick || (a.node ?? 0) - (b.node ?? 0))
      .flatMap(({ node }) =>
        node !== null &&
        !this.#provinces.includes(node) &&
        snapshot.view.nodes[node]?.owner === this.#me
          ? [node]
          : [],
      );
  }

  #watchCapital(danger: CapitalDanger): void {
    if (danger === (this.capital?.danger ?? 'none')) return;
    // A new danger: the next press of the alert key goes to the capital.
    if (this.capital === null) this.#cursor = -1;
    this.capital = danger === 'none' || this.#home === null ? null : { node: this.#home, danger };
  }

  /** An own `rally_walk_no_cp`: its strip hangs for `STAY_MS`, the newest first. */
  onStay(node: number, target: number | null): void {
    this.#staySeq += 1;
    const seq = this.#staySeq;
    this.stays = [{ seq, node, target }, ...this.stays];
    const timer = setTimeout(() => {
      this.#stayTimers = this.#stayTimers.filter((t) => t !== timer);
      this.stays = this.stays.filter((s) => s.seq !== seq);
    }, STAY_MS);
    this.#stayTimers.push(timer);
  }

  /** The places the strips on screen name: a strip about several cities names its first one. */
  spoken(): number[] {
    return [this.capital ?? this.current[0], this.overflow[0], ...this.stays].flatMap((a) =>
      a === undefined ? [] : [a.node],
    );
  }

  reset(): void {
    this.current = [];
    this.capital = null;
    this.overflow = [];
    this.#fights = [];
    this.clearStays();
    this.#cursor = -1;
  }

  /** Takes the strips of the recruits down (a reset, the end of the match). */
  clearStays(): void {
    for (const timer of this.#stayTimers) clearTimeout(timer);
    this.#stayTimers = [];
    this.stays = [];
  }

  /**
   * The city the camera goes to on `Space`: the own capital in danger first (#1089), then the overcrowded
   * cities (a unit is lost there), the own cities with a fight, the cities they march on, one more per press,
   * round and round; `null` without any.
   */
  nextNode(): number | null {
    const nodes = [
      ...[...(this.capital === null ? [] : [this.capital]), ...this.overflow, ...this.stays].map(
        (a) => a.node,
      ),
      ...this.#fights,
      ...this.current.map((a) => a.node),
    ].filter((node, i, all) => all.indexOf(node) === i);
    if (nodes.length === 0) {
      this.#cursor = -1;
      return null;
    }
    this.#cursor = (this.#cursor + 1) % nodes.length;
    return nodes[this.#cursor] ?? null;
  }
}
