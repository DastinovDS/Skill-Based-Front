/**
 * What happens to every single unit of a fight (#1077, ui-style 84 and 85), told from the facts the
 * player is sent (`FightView`, the fight events, the groups and figures on the roads) and nothing else.
 * The view gives numbers by side; which unit of a side shoots, burns or falls is chosen by the drill, so
 * that the numbers of the view hold (AGENTS.md 7.1: no rule, no estimate, no odds).
 *
 * A story is a list of keys per unit ("from t0 to t1 it goes to this spot") with the times at which its
 * charge, its chevrons and its life change, the big helmets the survivors gather under, and the effects
 * (shots, the burn, the payment). So a frame is a function of the clock: a pause and a slow or a fast
 * replay need nothing special. The simulation ends a fight in one tick; the ending is only played.
 *
 * All times are of the clock of `lineTeller.ts`: render ticks, plus the time the picture has run on while
 * no snapshot came.
 */
import type { PlayerId, View } from '../protocol.gen.ts';
import { Drill, type Place, type Slot } from './lineDrill.ts';
import type { RenderEnemy, RenderGroup } from '../net/interpolate.ts';
import type { ByPlayer, OnRoad } from './lineFacts.ts';

/** A group or an enemy figure a helmet stands for, followed while it walks. */
export interface Mover {
  readonly id: string;
  readonly owner: PlayerId;
  /** Where it is now; the last place it was seen at once it is gone. */
  road: OnRoad | null;
  /** It walks towards the end `b` of its road. */
  toB: boolean;
  /** It has left the snapshot, or stands in a node. */
  gone: boolean;
}

/**
 * Somebody who comes up a road to a fight that goes on (#1136). In the match it walks on to the place
 * and joins there; on the picture it stops before it touches a line-up and waits.
 */
export interface Waiting {
  readonly id: string;
  readonly side: PlayerId;
  readonly edge: number;
  /** It walks towards the end `b` of its road. */
  readonly toB: boolean;
  /** It is drawn on the lane of the way from `a` to `b`: who turns back stays on its own. */
  readonly fromA: boolean;
  /** The line-up holds it back since then; `-Infinity`: it was met on its way. */
  readonly since: number;
  /** When it left the road: it has joined, or arrived after the end, or nobody sees it any more. */
  gone: number;
  how: 'joined' | 'arrived' | 'lost' | null;
  /** Where it is in the match, thousandths from the end `a`; the last place once it is gone. */
  pos: number;
  /** What it is drawn as, for the room it takes. */
  readonly units: number | null;
  /** The plate under an enemy figure; `null`: it has none. */
  readonly plate: string | null;
  /** An enemy figure with its pointer; else a group. */
  readonly figure: boolean;
  /** The piece of the map as it was seen last. */
  piece: RenderGroup | RenderEnemy | null;
}

/** A line-up that holds somebody back. Two do when a fight begins in the place where one has just ended. */
export interface Hold {
  readonly story: Story;
  readonly walker: Waiting;
}

export type Spot =
  | { readonly at: 'slot'; readonly slot: Slot; readonly epoch: number }
  | { readonly at: 'road'; readonly road: OnRoad }
  /** Where a reinforcement waited when it joined at `t`. */
  | { readonly at: 'wait'; readonly holds: readonly Hold[]; readonly t: number }
  | { readonly at: 'mover'; readonly mover: Mover }
  /** Where the units of a helmet stand when they gather; `i` of `n` helmets of their side. */
  | { readonly at: 'gather'; readonly i: number; readonly n: number }
  /** Where the helmet of the fight before stood at `t`: the next fight began before its end was over. */
  | { readonly at: 'helm'; readonly story: Story; readonly helm: Helm; readonly t: number }
  | { readonly at: 'centre' };

export interface Key {
  readonly t0: number;
  readonly t1: number;
  readonly spot: Spot;
}

export interface Unit {
  readonly id: number;
  readonly side: PlayerId;
  readonly born: number;
  readonly keys: Key[];
  /** The group it belongs to, or the road an opponent came by. */
  readonly team: string;
  readonly charge: {
    readonly t: number;
    readonly on: boolean;
    readonly by: 'view' | 'shot' | 'burn';
  }[];
  /** The bonus shots it carries, and the charge the plains are about to take. */
  readonly up: { readonly t: number; readonly n: number }[];
  readonly down: { readonly t: number; readonly n: number }[];
  /** When it goes out of the picture without a helmet to go under. */
  fell: number | null;
  /** The big helmet it goes under. */
  helm: Helm | null;
}

/** The survivors of a group (or of a side) under one helmet with its number. */
export interface Helm {
  readonly side: PlayerId;
  /** The units start to close up, and the helmet stands. */
  readonly t0: number;
  readonly t1: number;
  readonly units: readonly Unit[];
  readonly keys: Key[];
  readonly counts: { readonly t: number; readonly units: number; readonly charged: number }[];
  /** The group or figure it stands for until it is gone. */
  mover: Mover | null;
  /** The piece of the map takes over; `Infinity` while that is not known yet. */
  gone: number;
  /** It goes out of sight, nobody takes over. */
  lost: boolean;
}

export type Ending = 'captured' | 'held' | 'bounced' | 'unpaid' | 'road' | 'draw';

export type Fx =
  | {
      readonly kind: 'meet';
      readonly t0: number;
      readonly from: readonly [Unit, Unit];
      readonly bonus: readonly [boolean, boolean];
    }
  | {
      readonly kind: 'hit';
      readonly t0: number;
      readonly from: Unit;
      readonly to: Unit;
      readonly bonus: boolean;
    }
  | { readonly kind: 'burn'; readonly t0: number; readonly unit: Unit }
  | { readonly kind: 'pay'; readonly t0: number; readonly helm: Helm }
  | { readonly kind: 'owe'; readonly t0: number }
  | { readonly kind: 'verdict'; readonly t0: number; readonly result: Ending };

/** The clock of a round, ticks (10 a second): one thing after another. */
export const BEAT = {
  /** The helmet opens: the units go to their places, `stagger` after each other. */
  open: 7,
  stagger: 0.4,
  /** The last of a group of ten stands this long after the first. */
  settled: 4,
  /** The next shooter steps forward this long before the round. */
  ready: 5,
  burn: 7,
  /** A shot flies to the middle, or to the unit it kills. */
  meet: 4,
  hit: 5,
  /** The shooters go to their next place. */
  after: 5,
  move: 4,
  /** A fallen helmet goes out completely. */
  fall: 4,
  /** The fight is decided: the survivors close up under one helmet, which stands a moment, then goes. */
  gather: 5,
  stand: 1.5,
  walk: 7,
  pay: 6,
  /** The city changes its colour this long after the charge has left the helmet. */
  flip: 3,
  /** The amber sign of a missing charge. */
  owe: 8,
  /** A helmet nobody takes over fades. */
  fade: 3,
  /** Something new happens before the end is over: the rest of it is played in this time. */
  hasty: 4,
} as const;

/** The ending at a capital, in a hurry: the result opens 1.7 s after `match_end` (`resultDelay.ts`). */
export const CAPITAL_BEAT = { ...BEAT, hit: 4, gather: 2, stand: 0, walk: 3, flip: 0 } as const;

export interface Epoch {
  readonly t: number;
  /** The ground of each player from this arrival on. */
  readonly places: Readonly<ByPlayer<readonly Place[]>>;
  /**
   * What the search for the ground reads of this moment (#1136), so that it finds the same place
   * whenever it is asked, after a seek too: the view, and the line-ups that stood there already.
   */
  readonly view: View;
  beside: readonly { readonly story: Story; readonly epoch: number }[];
}

export interface Story {
  readonly key: string;
  readonly node: number | null;
  readonly edge: number | null;
  readonly point: number | null;
  readonly attacker: PlayerId | null;
  /** The side that stands outside: the attacker; on a road the side that came from its end `b`. */
  readonly outer: PlayerId;
  /** The road the attack came by. */
  road: number | null;
  /** The clock of the contact. */
  readonly start: number;
  /** It was met in the middle (a seek, a reconnect): no opening. */
  readonly under: boolean;
  readonly units: Unit[];
  readonly drills: Readonly<ByPlayer<Drill<Unit>>>;
  readonly fx: Fx[];
  /** The big helmets of the end. */
  readonly helms: Helm[];
  /** The places of each side from each arrival on. */
  readonly epochs: Epoch[];
  /** The rounds with a shot or a burn, for the still picture of less motion. */
  readonly rounds: number[];
  /** The units lost to a shot, each with the moment it was hit (the fallen of #1110 lie there). */
  readonly fallen: { readonly unit: Unit; readonly t: number }[];
  /** When the last shot of the fight landed; `null`: it goes on. */
  lastShot: number | null;
  /** A new fight in the same place takes its fallen away at this time. */
  cleared: number;
  ending: Ending | null;
  /** The clock of the tick the fight ended in, and that tick. */
  end: number | null;
  endTick: number;
  /** The tick of the first snapshot without the fight (a replay has two a second). */
  gone: number;
  /** The groups and the figures the line-up stands for while the fight goes on, by id. */
  readonly taken: Set<string>;
  /** Who comes up a road to the fight while it goes on, the nearest first, by id. */
  readonly waiting: Map<string, Waiting>;
  /** From then on they walk on: the survivors have closed up; `Infinity`: the fight goes on. */
  free: number;
  /** What the player saw just before the end: a taken city keeps its look until `flip`. */
  was: View | null;
  /** When a captured city changes hands on the picture. */
  flip: number | null;
  /** The place itself is at rest again: its garrison, its store (a helmet may still be on its way). */
  calm: number;
  /** Nothing of the line-up is left. */
  over: number;
}

/** The last entry of a list of changes at `t`. */
export function at<T extends { readonly t: number }>(list: readonly T[], t: number): T | undefined {
  let found: T | undefined;
  for (const x of list) if (x.t <= t) found = x;
  return found;
}

/** The road somebody came by; `null`: by none. */
export function roadOf(spot: Spot | undefined): OnRoad | null {
  if (spot?.at === 'road') return spot.road;
  const walker = spot?.at === 'wait' ? spot.holds[0]?.walker : undefined;
  return walker === undefined ? null : { edge: walker.edge, pos: walker.pos };
}

export const isAt = (spot: Spot, at: Spot['at']): boolean => spot.at === at;
export const isCharged = (unit: Unit): boolean => unit.charge.at(-1)?.on === true;
export const bonusOf = (unit: Unit): number => unit.up.at(-1)?.n ?? 0;

/** The units of `side` standing in the line-up at `t`. */
export function standing(story: Story, side: PlayerId, t: number): Unit[] {
  return story.units.filter(
    (u) =>
      u.side === side &&
      u.born <= t &&
      (u.fell === null || u.fell > t) &&
      (u.helm === null || u.helm.t0 > t),
  );
}

/**
 * The time a picture with less motion holds: the state the last thing has left, changed once a round;
 * at the end the helmets where they come to stand, without the ways between.
 */
export function stillClock(story: Story, t: number): number {
  // Who joins stands in its place at once, not only after the next round.
  const joined = story.epochs
    .slice(1)
    .filter((e) => e.t <= t)
    .map((e) => e.t + BEAT.open + BEAT.settled);
  const passed = [story.start + BEAT.open, ...story.rounds.map((r) => r + 10)].filter(
    (x) => x <= t,
  );
  if (passed.length === 0) return Math.max(t, story.start + BEAT.open, ...joined);
  const last = Math.max(...passed, ...joined);
  const h = story.helms[0];
  if (h === undefined || t < h.t1) return last + 0.5;
  const stops = [h.t1, ...h.keys.slice(1).map((k) => k.t1), story.flip ?? h.t1];
  return stops.filter((x) => x <= t).at(-1) ?? h.t1;
}
