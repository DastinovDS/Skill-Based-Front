/**
 * The fights of the picture behind the menu (#1148) as the match tells one (#1077): a fixed script of who
 * stands there and who shoots goes through the match's own `LineTeller`, as the frames of a match would,
 * and what comes back is its story: who opens to which place, shoots, falls, gathers and walks in.
 * Decoration: the script says every round and its end, nothing is worked out here.
 *
 * Pure: no canvas, no PixiJS.
 */
import { EDGE_LENGTH } from '../net/interpolate.ts';
import type { EventMsg, Location, MapFile, PlayerId, SnapshotMsg } from '../protocol.gen.ts';
import { FALLEN } from '../render/fallenLayout.ts';
import { BEAT, type Story } from '../render/lineStory.ts';
import { LineTeller } from '../render/lineTeller.ts';

/** The units of a side, and how many of them have a charge. */
export type Force = readonly [units: number, charged: number];

/** Who shoots in a round: one player, whose shot takes a unit, or both, whose shots cancel. */
export type Round = PlayerId | 'both';

export interface Fight {
  /** The place it is for; `null`: it stands in the middle of `road`. */
  readonly node: number | null;
  /** The road (its number on the map) the side outside came by. */
  readonly road: number;
  /** The road the other side came by to a place nobody holds; it stands in the place without one. */
  readonly inner?: number;
  /** Who came from outside; on a road, from its end `b`. */
  readonly outer: PlayerId;
  /** By player id. */
  readonly forces: readonly [Force, Force];
  readonly rounds: readonly Round[];
  /** The rounds, ticks after the contact; without them every `ROUND_TICKS`. */
  readonly times?: readonly number[];
  /** How it ends after the last round: with the city taken, on the road, or not at all. */
  readonly end: 'captured' | 'road' | null;
}

/** A round lasts 2 s (DEC-32); the first one comes one round after the contact. */
export const ROUND_TICKS = 20;
/** The clock of a story at the contact, ticks. */
export const CONTACT = 100;

/** What follows the last round of a fight for a city, ticks from the contact. */
export interface FightTimes {
  /** The last shot lands. */
  readonly lastShot: number;
  /** The winner is in the city and it changes hands. */
  readonly flip: number;
  /** The place is at rest: whoever stands there is the picture's again. */
  readonly calm: number;
  /** The fallen are gone. */
  readonly over: number;
}

/** The times of a fight of `rounds` rounds that ends with the city taken (ui-style 85 and 91). */
export function fightTimes(rounds: number): FightTimes {
  const lastShot = rounds * ROUND_TICKS + BEAT.hit;
  const paid = lastShot + BEAT.gather + BEAT.stand + BEAT.walk + 0.5;
  return {
    lastShot,
    flip: paid + BEAT.flip,
    calm: paid + BEAT.pay + 1,
    over: lastShot + FALLEN.until + FALLEN.out,
  };
}

const OWNERS: ReadonlyMap<string, PlayerId> = new Map([
  ['0', 0],
  ['1', 1],
]);

/** The story of `fight` on `map`, its contact at `CONTACT`. */
export function tellFight(map: MapFile, fight: Fight): Story {
  const teller = new LineTeller(map, 0);
  const inner: PlayerId = fight.outer === 0 ? 1 : 0;
  const ticks = fight.rounds.map((_, i) => CONTACT + (fight.times?.[i] ?? (i + 1) * ROUND_TICKS));
  const last = Math.ceil(ticks.at(-1) ?? CONTACT);
  const forces = fight.forces.map((f) => [...f]) as [[number, number], [number, number]];

  /** Where the group of `side` is: on its road before the contact and in a fight on one. */
  const place = (side: PlayerId, before: boolean): Location => {
    const road = side === fight.outer ? fight.road : (fight.inner ?? null);
    const edge = map.edges[road ?? fight.road];
    if (fight.node === null)
      return {
        kind: 'edge',
        edge: fight.road,
        from_node: (side === fight.outer ? edge?.b : edge?.a) ?? 0,
        progress: before ? EDGE_LENGTH / 2 - 10 : EDGE_LENGTH / 2,
      };
    if (!before || road === null) return { kind: 'node', node: fight.node };
    const from_node = (edge?.a === fight.node ? edge.b : edge?.a) ?? 0;
    return { kind: 'edge', edge: road, from_node, progress: EDGE_LENGTH - 10 };
  };

  const nodes = (side: PlayerId): unknown[] =>
    map.nodes.map((n) => ({ id: n.id, owner: n.id === fight.node ? side : null }));
  const show = (tick: number, on: boolean, events: readonly EventMsg[]): void => {
    const before = tick < CONTACT;
    const groups = ([0, 1] as const).flatMap((side) => {
      const [units, charged] = forces[side];
      return units <= 0
        ? []
        : [{ id: String(side), units, charged, location: place(side, before), order: null }];
    });
    const ongoing = {
      id: 'fight',
      node: fight.node,
      edge: fight.node === null ? fight.road : null,
      point: fight.node === null ? EDGE_LENGTH : null,
      attacker: fight.node === null || fight.inner !== undefined ? null : fight.outer,
      start_tick: CONTACT,
      next_round_tick: ticks.find((t) => t > tick) ?? Infinity,
      groups: groups.map((g) => g.id),
      enemy_units: forces[1][0],
      enemy_charged: forces[1][1],
      virtual_left: [0, 0],
      last_round: null,
    };
    // Only what the teller reads of a snapshot.
    const base = {
      type: 'snapshot',
      tick,
      view: {
        nodes: nodes(on || before ? inner : fight.outer),
        edges: [],
        groups,
        intents: [],
        fights: on ? [ongoing] : [],
      },
    } as unknown as SnapshotMsg;
    const seen = groups.map((g, i) => ({
      group: base.view.groups[i] as SnapshotMsg['view']['groups'][number],
      owner: OWNERS.get(g.id) ?? 0,
      location: g.location,
    }));
    teller.update({ tick, base, groups: seen, packets: [], enemies: [], owners: OWNERS }, events);
  };

  show(CONTACT - 1, false, []);
  show(CONTACT, true, []);
  const story = teller.stories[0];
  if (story === undefined) throw new Error('the teller has told no fight');
  for (let tick = CONTACT + 1; tick <= last; tick++) {
    const events: EventMsg[] = [];
    const round = fight.rounds[ticks.findIndex((t) => Math.ceil(t) === tick)];
    const over = tick === last && fight.end !== null;
    if (round !== undefined) {
      const shots = ([0, 1] as const).map((side) => Number(round === 'both' || round === side));
      const losses = [round === 1 ? 1 : 0, round === 0 ? 1 : 0];
      for (const side of [0, 1] as const) {
        forces[side][1] -= shots[side] ?? 0;
        forces[side][0] -= losses[side] ?? 0;
      }
      events.push(
        event(tick, 'fight_round', {
          shots_0: shots[0] ?? 0,
          shots_1: shots[1] ?? 0,
          spent_0: shots[0] ?? 0,
          spent_1: shots[1] ?? 0,
          losses_0: losses[0] ?? 0,
          losses_1: losses[1] ?? 0,
        }),
      );
    }
    if (over) {
      const winner: PlayerId = forces[0][0] > 0 ? 0 : 1;
      const captured = fight.end === 'captured';
      // The capture costs the winner a charge (DEC-38).
      if (captured) forces[winner][1] -= 1;
      events.push(event(tick, 'fight_ended', { winner, captured }));
    }
    show(tick, !over, events);
  }
  return story;
}

const event = (tick: number, kind: string, data: EventMsg['data']): EventMsg => ({
  type: 'event',
  tick,
  kind,
  data: { fight: 'fight', ...data },
});
