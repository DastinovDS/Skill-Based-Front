/**
 * The triggers of the hints of a match (`docs/design/tutorial.md`, section 5): which hint may show
 * now, read from the snapshots, the events and the refused clicks the client has anyway. Plain
 * TypeScript. A trigger compares fields of the own view and of own events; it never works out a rule
 * (`AGENTS.md` 7.1).
 *
 * - H1, a bigger map: 5 s into the match; the own capital.
 * - H2, over its capacity: the first own node with `attrition_in` set, while it is.
 * - H3, full warehouses or CP at the cap: the first own `charge_burned` or `cp_burned`.
 * - H4, strike together: an own group joins a fight that already had a round (`groups` of the
 *   fight grows while `last_round` is set and later than the contact: the plains take their charge
 *   in the tick of contact, DEC-45, which is no round of shots).
 * - H6, no way back: the player tries to take a group out of a fight that holds it (DEC-40).
 * - H7, an enemy planned order: an enemy intent is in the view, while it is; its target.
 * - H8, cut off: the first own `starvation` (a pocket spent charges, DEC-43 item H).
 * - H9, new recruits: the first own `recruited`; that city.
 *
 * Whether a hint was shown, the hints are off or an Advanced chapter is done is the coach's
 * question (`hintCoach.svelte.ts`).
 */
import type { EventMsg, MapFile, PlayerId, SnapshotMsg, View } from '../protocol.gen.ts';
import type { HintId } from './progress.ts';

/** H1 shows this many seconds into the match. */
export const BIGGER_MAP_AFTER_S = 5;

/** A hint ready to show: what it says and where it points. */
export interface HintShow {
  readonly id: HintId;
  /** H3: the stock that is full (the charges point at the stance chip, the CP at the gauge). */
  readonly variant: 'charges' | 'cp' | null;
  /** The place the card points at and the map rings; null for a HUD piece or a road. */
  readonly node: number | null;
  /** A fight on a road (H4, H6): its two ends. */
  readonly road: readonly [number, number] | null;
  /** The HUD piece the card points at (H3). */
  readonly hud: 'stance' | 'cp' | null;
}

/** The more urgent first: of two cases at once only the first shows (section 5). */
const URGENCY: readonly HintId[] = ['H6', 'H8', 'H2', 'H7', 'H4', 'H3', 'H9', 'H1'];

function show(id: HintId, at: Partial<Omit<HintShow, 'id'>>): HintShow {
  return { id, variant: null, node: null, road: null, hud: null, ...at };
}

/** What the player may click at any moment of a match: a card of a hint stands off it (#1146). */
export interface OwnThings {
  /** The places the own groups stand in. */
  readonly groups: readonly number[];
  /** The roads they walk or fight on, by their two ends. */
  readonly roads: readonly (readonly [number, number])[];
  /** The own places (their menus) and the places a road away from a group (its next orders). */
  readonly places: readonly number[];
}

export class HintWatcher {
  readonly #map: MapFile;
  readonly #me: PlayerId;
  readonly #tickHz: number;
  /** The hints whose trigger fired (H2 and H7 are read from the latest view instead). */
  readonly #fired = new Map<HintId, HintShow>();
  /** Hints already shown (or passed over): never fired again. */
  readonly #gone = new Set<HintId>();
  /** Hints whose card found no spot: kept while their reason holds (section 8.1). */
  readonly #waiting = new Set<HintId>();
  /** The own CP when the CP version of H3 began to wait. */
  #cpAtWait = 0;
  #view: View | null = null;
  /** The fights of the previous snapshot: their own groups. */
  #fights = new Map<string, ReadonlySet<string>>();

  constructor(map: MapFile, me: PlayerId, tickHz: number) {
    this.#map = map;
    this.#me = me;
    this.#tickHz = tickHz;
  }

  own(): OwnThings {
    const groups = new Set<number>();
    const edges = new Set<number>();
    for (const { location } of this.#view?.groups ?? []) {
      if (location.kind === 'node') groups.add(location.node);
      else edges.add(location.edge);
    }
    const places = new Set(
      this.#view?.nodes.filter((node) => node.owner === this.#me).map((node) => node.id),
    );
    for (const { a, b } of this.#map.edges) {
      if (groups.has(a)) places.add(b);
      if (groups.has(b)) places.add(a);
    }
    const roads = this.#map.edges
      .filter((edge) => edges.has(edge.id))
      .map((edge) => [edge.a, edge.b] as const);
    return { groups: [...groups], roads, places: [...places] };
  }

  onSnapshot(msg: SnapshotMsg): void {
    const view = msg.view;
    this.#view = view;
    if (msg.tick >= BIGGER_MAP_AFTER_S * this.#tickHz) {
      const capital = this.#map.nodes.find((node) => node.capital_of === this.#me);
      this.#fire(show('H1', { node: capital?.id ?? null }));
    }
    const fights = new Map<string, ReadonlySet<string>>();
    for (const fight of view.fights) {
      const before = this.#fights.get(fight.id);
      const grew = before !== undefined && fight.groups.some((group) => !before.has(group));
      const last = fight.last_round;
      if (grew && last !== null && last.tick > fight.start_tick) {
        this.#fire(this.#atFight('H4', fight));
      }
      fights.set(fight.id, new Set(fight.groups));
    }
    this.#fights = fights;
  }

  #atFight(id: HintId, fight: View['fights'][number]): HintShow {
    if (fight.node !== null) return show(id, { node: fight.node });
    const edge = fight.edge === null ? undefined : this.#map.edges[fight.edge];
    return show(id, { road: edge === undefined ? null : [edge.a, edge.b] });
  }

  onEvent(msg: EventMsg): void {
    if (msg.data['player'] !== this.#me) return;
    const node = msg.data['node'];
    if (msg.kind === 'charge_burned') {
      this.#fire(show('H3', { variant: 'charges', hud: 'stance' }));
    } else if (msg.kind === 'cp_burned') {
      this.#fire(show('H3', { variant: 'cp', hud: 'cp' }));
    } else if (msg.kind === 'starvation' && typeof node === 'number') {
      this.#fire(show('H8', { node }));
    } else if (msg.kind === 'recruited' && typeof node === 'number') {
      this.#fire(show('H9', { node }));
    }
  }

  /** The player gave `group`, held by a fight, an order the client does not send (DEC-40). */
  onHeld(group: string): void {
    const fight = this.#view?.fights.find((f) => f.groups.includes(group));
    if (fight !== undefined) this.#fire(this.#atFight('H6', fight));
  }

  /** The card of `id` found no spot: the case is kept while its reason holds. */
  wait(id: HintId): void {
    if (this.#waiting.has(id)) return;
    this.#waiting.add(id);
    if (id === 'H3') this.#cpAtWait = this.#view?.me.cp ?? 0;
  }

  waits(id: HintId): boolean {
    return this.#waiting.has(id);
  }

  /**
   * The cases that did not show now are let go: each hint waits for its next one. Those that wait
   * for a spot are kept.
   */
  miss(): void {
    for (const id of this.#fired.keys()) if (!this.#waiting.has(id)) this.#fired.delete(id);
  }

  /** Whether what a waiting hint speaks of is still so, by the fields of the latest own view. */
  #holds(hint: HintShow): boolean {
    const view = this.#view;
    if (view === null) return false;
    const node = hint.node === null ? undefined : view.nodes[hint.node];
    switch (hint.id) {
      case 'H3':
        return hint.variant === 'cp'
          ? view.me.cp >= this.#cpAtWait
          : view.nodes.some(
              (n) =>
                n.owner === this.#me && n.warehouse_cap !== null && n.warehouse === n.warehouse_cap,
            );
      case 'H8':
        return node?.owner === this.#me && node.starve_in !== null;
      case 'H9':
        return view.groups.some(
          (g) => g.location.kind === 'node' && g.location.node === hint.node && g.charged < g.units,
        );
      case 'H4':
      case 'H6':
        return view.fights.some((fight) => {
          if (hint.node !== null) return fight.node === hint.node;
          const edge = fight.edge === null ? undefined : this.#map.edges[fight.edge];
          return edge !== undefined && edge.a === hint.road?.[0] && edge.b === hint.road[1];
        });
      default:
        // The size of the map stays; H2 and H7 are read from the view in `ready`.
        return true;
    }
  }

  #fire(hint: HintShow): void {
    // A new case takes the place of one that waits, so the card speaks of the latest.
    if (this.#gone.has(hint.id) || (this.#fired.has(hint.id) && !this.#waiting.has(hint.id)))
      return;
    if (hint.id === 'H3' && this.#waiting.has('H3')) this.#cpAtWait = this.#view?.me.cp ?? 0;
    this.#fired.set(hint.id, hint);
  }

  /** The hints that may show now, the most urgent first. */
  ready(): HintShow[] {
    const out: HintShow[] = [];
    for (const id of URGENCY) {
      if (this.#gone.has(id)) continue;
      if (id === 'H2') {
        const node = this.#view?.nodes.find((n) => n.owner === this.#me && n.attrition_in !== null);
        if (node !== undefined) out.push(show('H2', { node: node.id }));
        else this.#waiting.delete(id);
        continue;
      }
      if (id === 'H7') {
        const intent = this.#view?.intents.find((i) => i.owner !== this.#me && i.target !== null);
        if (intent !== undefined) out.push(show('H7', { node: intent.target }));
        else this.#waiting.delete(id);
        continue;
      }
      const hint = this.#fired.get(id);
      if (hint === undefined) continue;
      if (this.#waiting.has(id) && !this.#holds(hint)) {
        // Not shown, not seen: its next case fires again.
        this.#fired.delete(id);
        this.#waiting.delete(id);
        continue;
      }
      out.push(hint);
    }
    return out;
  }

  /** The hint showed, or will never show: its trigger is not asked again. */
  drop(id: HintId): void {
    this.#gone.add(id);
    this.#fired.delete(id);
    this.#waiting.delete(id);
  }
}
