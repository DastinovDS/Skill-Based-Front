/**
 * What happens to every single unit of a fight, from the facts player 0 is sent (`FightView`, the fight
 * events, the figures on the roads) and nothing else. The view gives numbers by side; which unit of a
 * side shoots, burns or falls is chosen here by the drill, so that the numbers of the view
 * hold at every tick (`check()`).
 *
 * A story is a list of keys per unit: "from tick t0 to t1 it goes to this spot", plus the ticks at which
 * its charge, its chevrons and its life change, plus the big helmets the survivors gather under, plus the
 * effects (shots, burns, the payment). So a frame
 * is a pure function of the render tick, and pause, step and scrub need nothing special. Every key
 * follows from an event that has come or from `next_round_tick`; nothing looks ahead.
 */
import type { EventMsg, MapFile, SnapshotMsg } from '@client/protocol.gen.ts';
import { Drill, type Slot } from './drills.ts';

/** A place of a line-up without its state. */
export type Place = Pick<Slot, 'x' | 'row'>;

/** 0: the viewing player, 1: the opponent. */
export type Side = 0 | 1;
export const SIDES: readonly Side[] = [0, 1];

/** A place on a road: thousandths from the end `a`. */
export interface OnRoad {
  readonly edge: number;
  readonly pos: number;
}

export type Spot =
  | { readonly at: 'slot'; readonly slot: Slot; readonly epoch: number }
  /** On the road by the city, where a group comes in or leaves; `track`: where it is by film tick. */
  | { readonly at: 'road'; readonly road: OnRoad; readonly track?: readonly (OnRoad | null)[] }
  /** Where the units of a helmet stand when they gather; `i` of `n` helmets of their side. */
  | { readonly at: 'gather'; readonly i: number; readonly n: number }
  /** Where the helmet of the fight before is at that tick (the next fight began before its end was over). */
  | { readonly at: 'helm'; readonly story: Story; readonly helm: Helm; readonly t: number }
  | { readonly at: 'centre' };

export interface Key {
  readonly t0: number;
  readonly t1: number;
  readonly spot: Spot;
}

export interface Unit {
  readonly id: number;
  readonly side: Side;
  readonly born: number;
  readonly keys: Key[];
  /** The own group it belongs to, or the road an enemy came by. */
  readonly team: string;
  /** The charge from each tick on. */
  readonly charge: { t: number; on: boolean; by: 'start' | 'shot' | 'burn' | 'pay' }[];
  /** The bonus shots it carries from each tick on, and the charge the plains will take. */
  readonly up: { t: number; n: number }[];
  readonly down: { t: number; n: number }[];
  /** The tick it falls. */
  fell: number | null;
  /** The big helmet it goes under, and when it is there. */
  helm: Helm | null;
}

/** The survivors of a group (or of a whole side) under one helmet with its number, as the client draws it. */
export interface Helm {
  readonly side: Side;
  /** The units start to close up, and the helmet stands. */
  readonly t0: number;
  readonly t1: number;
  readonly units: readonly Unit[];
  readonly keys: Key[];
  readonly counts: { t: number; units: number; charged: number }[];
  /** The client's own helmet takes over. */
  gone: number;
  /** It has gone out of sight, nobody takes over. */
  lost: boolean;
}

export type Fx =
  | { readonly kind: 'meet'; readonly t0: number; readonly from: readonly [Unit, Unit]; readonly bonus: readonly [boolean, boolean] }
  | { readonly kind: 'hit'; readonly t0: number; readonly from: Unit; readonly to: Unit; readonly bonus: boolean }
  | { readonly kind: 'burn'; readonly t0: number; readonly unit: Unit }
  | { readonly kind: 'pay'; readonly t0: number; readonly helm: Helm }
  | { readonly kind: 'owe'; readonly t0: number }
  | { readonly kind: 'verdict'; readonly t0: number; readonly result: Ending };

export type Ending = 'captured' | 'held' | 'bounced' | 'unpaid' | 'road' | 'draw';

/** The clock of a round, ticks (10 a second). One thing after another: nothing overlaps on purpose. */
export const BEAT = {
  open: 7,
  /** The next shooter steps forward this long before the round. */
  ready: 5,
  burn: 7,
  /** When the plains burn in the tick of a round with shots, the shots wait this long. */
  burnLead: 8,
  /** A shot flies to the middle, or to the unit it kills. */
  meet: 4,
  hit: 5,
  /** The shooters go to their next place. */
  after: 5,
  move: 4,
  /** The fallen helmet goes out completely. */
  fall: 4,
  /** The fight is decided: the survivors close up under one helmet, which stands a moment, then goes. */
  gather: 5,
  stand: 1.5,
  walk: 7,
  pay: 6,
  /** The city changes its colour this long after the charge has left the helmet. */
  flip: 3,
  /** Something new happens before the end is over: the rest of it is played in this time. */
  hasty: 4,
} as const;

/** How far from the middle of a city the outer line of a line-up stands, world units at 100 %. */
const AWAY = 104;

export interface Story {
  readonly key: string;
  readonly node: number | null;
  readonly edge: number | null;
  readonly point: number | null;
  /** The road the attack came by (a node), the side that attacks. */
  readonly attacker: Side | null;
  readonly road: number | null;
  /** The road the own side came by, when it has none of the city's middle (a neutral node, a road). */
  readonly start: number;
  /** The tick of contact is before the film starts: no opening. */
  readonly under: boolean;
  /** When the line-up is over and the client's own helmets stand again. */
  over: number;
  /** When the city changes hands on the picture. */
  flip: number | null;
  readonly ending: Ending | null;
  readonly endTick: number | null;
  readonly units: Unit[];
  readonly fx: Fx[];
  /** The big helmets of the end. */
  readonly helms: Helm[];
  /** The places of each side from each arrival on. */
  readonly epochs: { t: number; places: readonly [readonly Place[], readonly Place[]] }[];
  /** The place itself is at rest again: its garrison, its store (a helmet may still be on its way back). */
  calm: number;
  /** The own groups and enemy figures on the roads a big helmet stands for, until it is gone. */
  readonly hides: { readonly id: string; readonly own: boolean; readonly helm: Helm }[];
  /** The ticks of the rounds and what was done in them, for the step buttons. */
  readonly rounds: number[];
}

type View = SnapshotMsg['view'];
type Fight = View['fights'][number];

const num = (data: EventMsg['data'], key: string): number => {
  const v = data[key];
  return typeof v === 'number' ? v : 0;
};
const pair = (data: EventMsg['data'], key: string): [number, number] => [num(data, `${key}_0`), num(data, `${key}_1`)];

/** Where an own group is at a tick, on a road. */
function roadOf(map: MapFile, view: View | undefined, id: string): OnRoad | null {
  const g = view?.groups.find((x) => x.id === id);
  if (g === undefined || g.location.kind !== 'edge') return null;
  const edge = map.edges[g.location.edge];
  return { edge: g.location.edge, pos: edge?.a === g.location.from_node ? g.location.progress : 1000 - g.location.progress };
}

function figureOf(view: View | undefined, id: string): OnRoad | null {
  for (const e of view?.edges ?? []) for (const g of e.enemy_groups) if (g.id === id) return { edge: e.id, pos: g.pos };
  return null;
}

export class StoryTeller {
  private next = 0;

  constructor(
    private readonly map: MapFile,
    private readonly snaps: readonly SnapshotMsg[],
    private readonly events: readonly EventMsg[],
  ) {}

  /** The stories of every fight of the film; ticks count from the first snapshot. */
  tell(): Story[] {
    const out: Story[] = [];
    const seen = new Set<string>();
    this.snaps.forEach((s, i) => {
      for (const f of s.view.fights) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        // A fight that starts where another has just ended takes the place over, from where its helmet is.
        const before = f.node === null ? undefined : out.filter((o) => o.node === f.node && o.calm > i).at(-1);
        if (before !== undefined) {
          before.calm = i;
          if (before.flip !== null) before.flip = Math.min(before.flip, i);
          // The one in the city is in the new fight; those on their way back go on.
          for (const h of before.helms) if (h.keys.at(-1)?.spot.at === 'centre') h.gone = Math.min(h.gone, i);
        }
        out.push(this.fight(f, i, before ?? null));
      }
    });
    return out;
  }

  private view(i: number): View | undefined {
    return this.snaps[i]?.view;
  }

  private unit(side: Side, born: number, charged: boolean, spot: Spot, team: string): Unit {
    return {
      id: this.next++,
      side,
      born,
      team,
      keys: [{ t0: born - 1, t1: born, spot }],
      charge: [{ t: born, on: charged, by: 'start' }],
      up: [{ t: born, n: 0 }],
      down: [{ t: born, n: 0 }],
      fell: null,
      helm: null,
    };
  }

  private fight(first: Fight, i0: number, before0: Story | null): Story {
    const zero = (this.snaps[0] as SnapshotMsg).tick;
    const start = first.start_tick - zero;
    const under = start < 0 || i0 === 0;
    const drills: [Drill, Drill] = [new Drill(), new Drill()];
    const units: Unit[] = [];
    const fx: Fx[] = [];
    const helms: Helm[] = [];
    const epochs: Story['epochs'] = [];
    const rounds: number[] = [];
    const attacker = first.attacker;
    const node = first.node;
    let road: number | null = null;
    let known: Fight = first;
    const groupsIn = new Map<string, OnRoad | null>();
    const count: [number, number] = [0, 0];
    const charged: [number, number] = [0, 0];

    const into = (view: View | undefined, view0: View | undefined): OnRoad | null => {
      // The enemy figure that was walking into the place and is gone now.
      let best: OnRoad | null = null;
      let near = Infinity;
      const now = new Set((view0?.edges ?? []).flatMap((e) => e.enemy_groups.map((g) => g.id)));
      for (const e of view?.edges ?? []) {
        const edge = this.map.edges[e.id];
        if (edge === undefined || (node === null ? e.id !== first.edge : edge.a !== node && edge.b !== node)) continue;
        for (const g of e.enemy_groups) {
          if (now.has(g.id) || (node !== null && (g.toward_b ? edge.b : edge.a) !== node)) continue;
          const left = node === null ? 0 : g.toward_b ? 1000 - g.pos : g.pos;
          if (left < near) {
            near = left;
            best = { edge: e.id, pos: g.pos };
          }
        }
      }
      return best;
    };
    /** The end of a road at the place: where a group stands that has just come in by it. */
    const mouth = (r: OnRoad): OnRoad => {
      if (node === null) return r;
      const edge = this.map.edges[r.edge];
      return { edge: r.edge, pos: edge?.a === node ? 0 : 1000 };
    };

    /** Writes a key for every unit whose place the drill has changed. */
    const settle = (side: Side, t0: number, ticks: number, stagger = 0): void => {
      const drill = drills[side];
      const epoch = epochs.length - 1;
      let n = 0;
      for (const u of drill.units) {
        const slot = drill.slotOf(u);
        const last = u.keys[u.keys.length - 1]?.spot;
        if (last?.at === 'slot' && last.epoch === epoch && same(last.slot, slot)) continue;
        const t = Math.max(t0 + n * stagger, u.keys[u.keys.length - 1]?.t0 ?? 0);
        u.keys.push({ t0: t, t1: t + ticks, spot: { at: 'slot', slot, epoch } });
        n++;
      }
    };
    const epoch = (t: number): void => {
      epochs.push({
        t,
        places: [[...drills[0].ground], [...drills[1].ground]],
      });
    };
    const setUps = (side: Side, t: number, n: number): void => {
      const ups = drills[side].carry(n, chargedNow);
      for (const u of drills[side].units) {
        const now = ups.get(u) ?? 0;
        if (now !== (u.up[u.up.length - 1]?.n ?? 0)) u.up.push({ t, n: now });
      }
    };
    const chargedNow = (u: Unit): boolean => u.charge[u.charge.length - 1]?.on === true;
    const isDown = (u: Unit): boolean => (u.down[u.down.length - 1]?.n ?? 0) > 0;

    const join = (side: Side, i: number, n: number, c: number, from: Spot, team: string): void => {
      const fresh: Unit[] = [];
      // The garrison of a fight that was hardly over comes from where its helmet is.
      const was = from.at === 'centre' ? before0?.helms.find((h) => h.side === side && !h.lost) : undefined;
      const spot: Spot = was === undefined || before0 === null ? from : { at: 'helm', story: before0, helm: was, t: i };
      for (let k = 0; k < n; k++) fresh.push(this.unit(side, i, k < c, spot, team));
      units.push(...fresh);
      drills[side].join(fresh, chargedNow);
      count[side] += n;
      charged[side] += c;
    };

    let end: Story['endTick'] = null;
    let ending: Ending | null = null;
    let over = Infinity;
    let flip: number | null = null;
    let calm = Infinity;
    const hides: Story['hides'] = [];

    for (let i = i0; i < this.snaps.length; i++) {
      const tick = zero + i;
      const view = this.view(i) as View;
      const before = this.view(i - 1);
      const now = view.fights.find((f) => f.id === first.id);
      const here = this.events.filter((e) => e.tick === tick && e.data['fight'] === first.id);
      const round = here.find((e) => e.kind === 'fight_round');
      const ended = here.find((e) => e.kind === 'fight_ended');
      const losses = round === undefined ? [0, 0] : pair(round.data, 'losses');
      const spent = round === undefined ? [0, 0] : pair(round.data, 'spent');
      const burned = round === undefined ? [0, 0] : pair(round.data, 'burned');
      const shots = round === undefined ? [0, 0] : pair(round.data, 'shots');
      const virtual = round === undefined ? [0, 0] : pair(round.data, 'virtual');

      // 1. Who came in this tick (they shoot in a round of the same tick already).
      const came: Side[] = [];
      if (now !== undefined) {
        known = now;
        let own = 0;
        for (const id of now.groups) {
          if (groupsIn.has(id)) continue;
          const g = view.groups.find((x) => x.id === id);
          if (g === undefined) continue;
          const r = roadOf(this.map, before, id);
          groupsIn.set(id, r);
          // The numbers of the group when it came: before the round of this tick.
          const was = before?.groups.find((x) => x.id === id);
          const n = was?.units ?? g.units;
          const c = Math.min(n, was?.charged ?? g.charged);
          const where = roadOf(this.map, view, id);
          join(0, i, n, c, r === null ? (where === null ? { at: 'centre' } : { at: 'road', road: where }) : { at: 'road', road: mouth(r) }, id);
          own += n;
          if (r !== null && attacker === 0 && road === null) road = r.edge;
        }
        if (own > 0) came.push(0);
        const more = now.enemy_units + (losses[1] ?? 0) - count[1];
        if (more > 0) {
          const c = Math.min(more, Math.max(0, now.enemy_charged + (spent[1] ?? 0) + (burned[1] ?? 0) - charged[1]));
          const r = into(before, view);
          if (r !== null && attacker === 1 && road === null) road = r.edge;
          const home: Spot = i === i0 && attacker === 0 ? { at: 'centre' } : r === null ? this.guess(first, view, road) : { at: 'road', road: mouth(r) };
          join(1, i, more, c, home, home.at === 'road' ? `road ${String(home.road.edge)}` : 'home');
          came.push(1);
        }
        if (came.length > 0) {
          epoch(i);
          const total = SIDES.map((s) => (now.virtual_left[s] ?? 0) + (virtual[s] ?? 0));
          for (const side of SIDES) setUps(side, i, total[side] ?? 0);
          for (const side of SIDES) {
            const mute = (now.mute[side] ?? 0) + (burned[side] ?? 0);
            const marked = drills[side].units.some((u) => chargedNow(u) && isDown(u));
            if (mute > 0 && !marked) drills[side].weak(chargedNow, isDown)?.down.push({ t: i, n: 1 });
          }
          for (const side of SIDES) settle(side, i, i === i0 && under ? 0 : BEAT.open, came.includes(side) ? 0.4 : 0);
        }
      }

      // 2. The round.
      let done = i;
      if (round !== undefined) {
        const opening = came.length > 0 && !(i === i0 && under) ? BEAT.open + 1 : 0;
        const fires = (shots[0] ?? 0) + (shots[1] ?? 0) > 0;
        rounds.push(i);
        let t = i + opening;
        for (const side of SIDES) {
          for (let k = 0; k < (burned[side] ?? 0); k++) {
            const u = drills[side].units.find((x) => chargedNow(x) && isDown(x)) ?? drills[side].weak(chargedNow, isDown);
            if (u === undefined) continue;
            fx.push({ kind: 'burn', t0: t, unit: u });
            u.charge.push({ t: t + 2.4, on: false, by: 'burn' });
            u.down.push({ t, n: 0 });
            charged[side]--;
            drills[side].spent(u);
            settle(side, t + 3, BEAT.move);
          }
        }
        if ((burned[0] ?? 0) + (burned[1] ?? 0) > 0) t += fires ? BEAT.burnLead : BEAT.burn;
        done = t;
        if (fires) {
          const shooter: (Unit | undefined)[] = [undefined, undefined];
          const bonus: [boolean, boolean] = [false, false];
          for (const side of SIDES) {
            if ((shots[side] ?? 0) === 0) continue;
            shooter[side] = drills[side].next(chargedNow, isDown);
            bonus[side] = (virtual[side] ?? 0) > 0;
          }
          // The last shot: nobody steps back any more, the survivors close up at once.
          const final = ended !== undefined || now === undefined;
          const [a, b] = shooter;
          if (a !== undefined && b !== undefined) fx.push({ kind: 'meet', t0: t, from: [a, b], bonus });
          for (const side of SIDES) {
            const u = shooter[side];
            if (u === undefined) continue;
            const other = (1 - side) as Side;
            if (bonus[side]) {
              u.up.push({ t, n: Math.max(0, (u.up[u.up.length - 1]?.n ?? 1) - 1) });
              drills[side].readied(null);
              drills[side].bonusFired(u);
            } else {
              // The charge leaves, and in the same moment its helmet goes out.
              u.charge.push({ t, on: false, by: 'shot' });
              charged[side]--;
              drills[side].readied(null);
              drills[side].spent(u);
            }
            if (!final) settle(side, t + 2, BEAT.move);
            if ((losses[other] ?? 0) > 0 && shooter[other] === undefined) {
              const victim = drills[other].victim(drills[side].slotOf(u).x, chargedNow);
              if (victim !== undefined) {
                fx.push({ kind: 'hit', t0: t, from: u, to: victim, bonus: bonus[side] });
                victim.fell = t + BEAT.hit;
                drills[other].remove(victim);
                count[other]--;
              }
            }
          }
          done = t + ((losses[0] ?? 0) + (losses[1] ?? 0) > 0 ? BEAT.hit : BEAT.after);
        }
      }

      // 3. Units that left after the round: a defender caught at the gate goes on (DEC-37), or a crowded
      // city lost them (DEC-22): nobody is told to have left, so they fall.
      if (now !== undefined) {
        const ownNow = view.groups.filter((g) => now.groups.includes(g.id));
        const left0 = count[0] - ownNow.reduce((n, g) => n + g.units, 0);
        if (left0 > 0) {
          const g = [...groupsIn.keys()].map((id) => view.groups.find((x) => x.id === id)).find((x) => x !== undefined && !now.groups.includes(x.id));
          const c = charged[0] - ownNow.reduce((n, x) => n + x.charged, 0);
          this.leave(drills[0], 0, left0, c, done, g === undefined ? null : { id: g.id, track: this.track(i, g.id, true) }, helms, hides, chargedNow);
          count[0] -= left0;
          charged[0] -= c;
        }
        const left1 = count[1] - now.enemy_units;
        if (left1 > 0) {
          const c = charged[1] - now.enemy_charged;
          const figure = this.newFigure(view, before, first)[0];
          this.leave(drills[1], 1, left1, c, done, figure === undefined ? null : { id: figure.id, track: this.track(i, figure.id, false) }, helms, hides, chargedNow);
          count[1] -= left1;
          charged[1] -= c;
        }
      }

      // 4. The next shooter steps forward shortly before the next round.
      if (now !== undefined && now.next_round_tick - tick === BEAT.ready) {
        const T = i + BEAT.ready;
        const burnFirst = SIDES.some((s) => (now.mute[s] ?? 0) > 0);
        if (!burnFirst) {
          for (const side of SIDES) {
            const u = drills[side].next(chargedNow, isDown);
            if (u === undefined || drills[(1 - side) as Side].units.length === 0) continue;
            drills[side].readied(u);
            settle(side, T - BEAT.ready, BEAT.ready - 1);
          }
        }
      }

      // 5. The end.
      if (ended !== undefined || now === undefined) {
        end = i;
        // The last shot has landed: from here on nobody stands as a single unit any more.
        const T = done;
        const winner = ended?.data['winner'] === 0 ? 0 : ended?.data['winner'] === 1 ? 1 : null;
        const captured = ended?.data['captured'] === true;
        const alive = SIDES.map((s) => drills[s].units.length > 0);
        const taker = attacker ?? winner;
        ending =
          node === null
            ? winner === null ? 'draw' : 'road'
            : captured ? 'captured'
            : winner !== null && winner === attacker ? 'unpaid'
            : attacker !== null && alive[attacker] ? 'bounced'
            : winner === null ? 'draw' : 'held';
        const ready = T + BEAT.gather + BEAT.stand;
        /** The groups of a side that are on a road now: a helmet each, by the road they came. */
        const groupsOf = (side: Side): { id: string; units: number; charged: number; road: OnRoad | null; track: (OnRoad | null)[]; team: string }[] => {
          const list =
            side === 0
              ? [...groupsIn.keys()].flatMap((id) => view.groups.filter((g) => g.id === id)).map((g) => ({ id: g.id, units: g.units, charged: g.charged }))
              : this.newFigure(view, before, first).map((g) => ({ id: g.id, units: g.units ?? count[1], charged: g.charged ?? charged[1] }));
          return list.map((g) => {
            const track = this.track(i, g.id, side === 0);
            const road = track[i] ?? null;
            return { ...g, road, track, team: side === 0 ? g.id : `road ${String(road?.edge)}` };
          });
        };
        /** They gather, one helmet a group, and go: first to `via`, then back by their road. */
        const goHome = (side: Side, t: number, ticks: number, via: Key[] = []): number => {
          const groups = groupsOf(side);
          let rest = [...drills[side].units];
          let last = T + BEAT.gather;
          groups.forEach((g, k) => {
            const mine = [...rest.filter((u) => u.team === g.team), ...rest.filter((u) => u.team !== g.team)].slice(0, g.units);
            rest = rest.filter((u) => !mine.includes(u));
            if (mine.length === 0) return;
            const h = this.helm(side, T, mine, g.units, g.charged, k, groups.length);
            h.keys.push(...via, { t0: t, t1: t + ticks, spot: g.road === null ? { at: 'centre' } : { at: 'road', road: g.road, track: g.track } });
            last = Math.max(last, t + ticks);
            h.gone = Math.max(t + ticks, this.away(node, g.track, i));
            // A figure that is out of sight before the helmet has got there: it fades on the road.
            h.lost = side === 1 && (g.track[Math.floor(h.gone)] ?? null) === null;
            helms.push(h);
            hides.push({ id: g.id, own: side === 0, helm: h });
          });
          // Nobody tells where they went (a returning group that died on the way, a figure in the fog):
          // they gather all the same and go out of sight on the road they came by.
          if (rest.length > 0) {
            const spot = rest[0]?.keys[0]?.spot;
            const home = spot?.at === 'road' ? this.beyond(node, spot.road) : null;
            if (home === null) for (const u of rest) u.fell = T;
            else {
              const h = this.helm(side, T, rest, rest.length, rest.filter(chargedNow).length, groups.length, groups.length + 1);
              h.keys.push(...via, { t0: t, t1: t + ticks, spot: { at: 'road', road: home } });
              h.gone = last = t + ticks;
              h.lost = true;
              helms.push(h);
            }
          }
          return last;
        };
        /** All of them under one helmet. */
        const gather = (side: Side): Helm => {
          const team = drills[side].units;
          const h = this.helm(side, T, team, team.length, team.filter(chargedNow).length, 0, 1);
          helms.push(h);
          return h;
        };
        const walkIn = (): Key => ({ t0: ready, t1: ready + BEAT.walk, spot: { at: 'centre' } });
        const inside = ready + BEAT.walk;
        for (const side of SIDES) drills[side].readied(null);
        if (node === null || (attacker === null && !captured)) {
          over = Math.max(goHome(0, ready, BEAT.walk), goHome(1, ready, BEAT.walk));
          fx.push({ kind: 'verdict', t0: T, result: ending });
        } else if (taker !== null && ending === 'captured') {
          const h = gather(taker);
          h.keys.push(walkIn());
          let t = inside + 0.5;
          if (h.counts[0]!.charged > 0 && this.paid(view, taker, node, charged[taker], groupsIn)) {
            fx.push({ kind: 'pay', t0: t, helm: h });
            h.counts.push({ t, units: h.units.length, charged: h.counts[0]!.charged - 1 });
            charged[taker]--;
            flip = t + BEAT.flip;
            t += BEAT.pay;
          } else flip = t;
          h.gone = over = t + 1;
          calm = over;
          // Caught defenders on their road when the city falls: they go on.
          const rest = (1 - taker) as Side;
          if (drills[rest].units.length > 0) over = Math.max(over, goHome(rest, ready, BEAT.walk));
          const next = this.nextOrder(i, over, node, taker, groupsIn);
          if (next !== null) {
            // The group has a new order before its end is over: the city is taken at once, and the helmet
            // goes straight to where its group is.
            flip = Math.min(flip, next.t);
            hides.push({ id: next.id, own: taker === 0, helm: h });
            calm = next.t;
            for (const key of h.keys.filter((k) => k.t0 >= next.t)) h.keys.splice(h.keys.indexOf(key), 1);
            h.keys.push({ t0: Math.max(next.t, h.t1), t1: Math.max(next.t, h.t1) + BEAT.hasty, spot: next.spot });
            h.gone = over = Math.max(next.t, h.t1) + BEAT.hasty;
          }
        } else if (taker !== null && ending === 'unpaid') {
          fx.push({ kind: 'owe', t0: inside });
          calm = inside + 8 + BEAT.walk;
          over = goHome(taker, inside + 8, BEAT.walk + 1, [walkIn()]);
          const rest = (1 - taker) as Side;
          if (drills[rest].units.length > 0) over = Math.max(over, goHome(rest, ready, BEAT.walk));
        } else {
          const defender = (1 - (attacker ?? 1)) as Side;
          over = ready;
          if (alive[defender] === true) {
            const h = gather(defender);
            h.keys.push(walkIn());
            h.gone = over = inside;
          }
          calm = over;
          if (alive[1 - defender] === true) over = Math.max(over, goHome((1 - defender) as Side, ready, BEAT.walk + 1));
          fx.push({ kind: 'verdict', t0: T, result: ending });
        }
        over = Math.max(over, ...helms.map((h) => h.gone));
        calm = Math.min(calm, over);
        break;
      }
    }
    return {
      key: first.id,
      node,
      edge: first.edge,
      point: first.point,
      attacker,
      road: road ?? this.anyRoad(first, known),
      start: under ? -20 : start,
      under,
      over,
      flip,
      ending,
      endTick: end,
      units,
      helms,
      fx,
      epochs,
      calm,
      hides,
      rounds,
    };
  }

  /** Did the capture take a charge? The view of the next tick says so (DEC-38). */
  private paid(view: View, taker: Side, node: number, before: number, groups: ReadonlyMap<string, unknown>): boolean {
    if (taker === 1) {
      const seen = view.nodes[node]?.seen;
      return seen === null || seen === undefined || seen.enemy_charged === null || seen.enemy_charged < before;
    }
    return view.groups.filter((g) => groups.has(g.id)).reduce((n, g) => n + g.charged, 0) < before;
  }

  private helm(side: Side, t: number, units: readonly Unit[], n: number, charged: number, i: number, of: number): Helm {
    const h: Helm = {
      side,
      t0: t,
      t1: t + BEAT.gather,
      units,
      keys: [{ t0: t - 1, t1: t, spot: { at: 'gather', i, n: of } }],
      counts: [{ t, units: n, charged }],
      gone: Infinity,
      lost: false,
    };
    for (const u of units) u.helm = h;
    return h;
  }

  /** Where a group (or an enemy figure) is on the roads at every tick from `i` on. */
  private track(i: number, id: string, own: boolean): (OnRoad | null)[] {
    return this.snaps.map((s, j) => (j < i ? null : own ? roadOf(this.map, s.view, id) : figureOf(s.view, id)));
  }

  /** The end of the road that `road` is close to. */
  private near(road: OnRoad): number | null {
    const e = this.map.edges[road.edge];
    return e === undefined ? null : road.pos < 500 ? e.a : e.b;
  }

  /**
   * The tick at which a group that goes back has come as far from the city as its line-up stood: until
   * then its helmet is ahead of it and waits on the road, so it never walks towards the city first.
   */
  private away(node: number | null, track: readonly (OnRoad | null)[], i: number): number {
    if (node === null) return 0;
    for (let j = i; j < track.length; j++) {
      const at = track[j];
      if (at === null || at === undefined) return j;
      const e = this.map.edges[at.edge];
      const [a, b] = [this.map.nodes[e?.a ?? 0], this.map.nodes[e?.b ?? 0]];
      if (e === undefined || a === undefined || b === undefined) return j;
      const share = (e.a === node ? at.pos : 1000 - at.pos) / 1000;
      if (share * Math.hypot(a.x - b.x, a.y - b.y) >= AWAY) return j;
    }
    return track.length;
  }

  /** A point on the road a bit away from the place, towards where they came from. */
  private beyond(node: number | null, road: OnRoad): OnRoad {
    const from = node === null ? road.pos > 500 : this.map.edges[road.edge]?.a !== node;
    return { edge: road.edge, pos: from ? 650 : 350 };
  }

  /** The first new thing the winner does before the end is over: a new order, or it leaves the city. */
  private nextOrder(i: number, over: number, node: number, taker: Side, groups: ReadonlyMap<string, unknown>): { t: number; id: string; spot: Spot } | null {
    for (let j = i + 1; j < Math.min(over, this.snaps.length); j++) {
      const view = this.view(j) as View;
      if (taker === 0) {
        const g = view.groups.find((x) => groups.has(x.id) && x.location.kind === 'edge');
        if (g === undefined) continue;
        const track = this.track(j, g.id, true);
        return { t: j, id: g.id, spot: { at: 'road', road: track[j] as OnRoad, track } };
      }
      const g = view.edges.flatMap((e) => e.enemy_groups).find((x) => {
        const was = this.view(j - 1)?.edges.some((e) => e.enemy_groups.some((y) => y.id === x.id));
        const road = figureOf(view, x.id);
        const edge = road === null ? undefined : this.map.edges[road.edge];
        return was === false && road !== null && ((edge?.a === node && road.pos < 200) || (edge?.b === node && road.pos > 800));
      });
      if (g === undefined) continue;
      const track = this.track(j, g.id, false);
      return { t: j, id: g.id, spot: { at: 'road', road: track[j] as OnRoad, track } };
    }
    return null;
  }

  private leave(
    drill: Drill,
    side: Side,
    n: number,
    c: number,
    t: number,
    who: { id: string; track: (OnRoad | null)[] } | null,
    helms: Helm[],
    hides: Story['hides'],
    charged: (u: Unit) => boolean,
  ): void {
    const team = who === null ? [] : drill.units.filter((u) => u.team === who.id);
    const order = [...team, ...drill.units.filter((u) => !team.includes(u))];
    const go = [...order.filter(charged).slice(0, c), ...order.filter((u) => !charged(u)).slice(0, n - c)];
    for (const u of go) drill.remove(u);
    if (who === null) {
      for (const u of go) u.fell = t;
      return;
    }
    const h = this.helm(side, t, go, n, c, 0, 1);
    const road = who.track.find((x) => x !== null) ?? null;
    const from = h.t1 + BEAT.stand;
    h.keys.push({ t0: from, t1: from + BEAT.walk, spot: road === null ? { at: 'centre' } : { at: 'road', road, track: who.track } });
    const i = who.track.findIndex((x) => x !== null);
    h.gone = Math.max(from + BEAT.walk, i < 0 ? 0 : this.away(road === null ? null : this.near(road), who.track, i));
    helms.push(h);
    hides.push({ id: who.id, own: side === 0, helm: h });
  }

  /** The enemy figures that have just appeared on the roads of the place. */
  private newFigure(view: View, before: View | undefined, fight: Fight): { id: string; units: number | null; charged: number | null }[] {
    const was = new Set((before?.edges ?? []).flatMap((e) => e.enemy_groups.map((g) => g.id)));
    return view.edges.flatMap((e) => {
      const edge = this.map.edges[e.id];
      const near = fight.node === null ? e.id === fight.edge : edge?.a === fight.node || edge?.b === fight.node;
      return near ? e.enemy_groups.filter((g) => !was.has(g.id)) : [];
    });
  }

  /** The enemy came unseen: from a road to a node of its own, else from the road the fight is on. */
  private guess(fight: Fight, view: View, road: number | null): Spot {
    if (fight.edge !== null) return { at: 'road', road: { edge: fight.edge, pos: (fight.point ?? 1000) / 2 } };
    const e = road ?? this.anyRoad(fight, fight, view);
    if (e === null) return { at: 'centre' };
    return { at: 'road', road: { edge: e, pos: this.map.edges[e]?.a === fight.node ? 0 : 1000 } };
  }

  private anyRoad(fight: Fight, _known: Fight, view: View | undefined = this.view(0)): number | null {
    if (fight.node === null) return fight.edge;
    const foe = fight.attacker === 0 ? 0 : 1;
    let any: number | null = null;
    for (const [id, e] of this.map.edges.entries()) {
      if (e.a !== fight.node && e.b !== fight.node) continue;
      any ??= id;
      if (view?.nodes[e.a === fight.node ? e.b : e.a]?.owner === foe) return id;
    }
    return any;
  }
}

const same = (a: Slot, b: Slot): boolean =>
  a.x === b.x && a.row === b.row && a.up === b.up && a.back === b.back;

/** Whether the units of `story` tell the numbers of the view at every tick once their moves are done. */
export function check(story: Story, snaps: readonly SnapshotMsg[]): string[] {
  const wrong: string[] = [];
  snaps.forEach((s, i) => {
    const f = s.view.fights.find((x) => x.id === story.key);
    if (f === undefined) return;
    const own = s.view.groups.filter((g) => f.groups.includes(g.id));
    const facts = [
      [own.reduce((n, g) => n + g.units, 0), own.reduce((n, g) => n + g.charged, 0)],
      [f.enemy_units, f.enemy_charged],
    ];
    // Everything a tick has done is on the picture 18 ticks later, before the next round.
    const t = i + 0.01;
    const lag = 18;
    const last = snaps.slice(Math.max(0, i - lag), i + 1).some((x) => x.view.fights.find((y) => y.id === story.key)?.last_round?.tick === s.tick - ((s.tick - f.start_tick) % 20));
    if (!last && (i - story.start) % 20 !== 19) return;
    if ((s.tick - f.start_tick) % 20 !== 19) return;
    for (const side of SIDES) {
      const alive = story.units.filter((u) => u.side === side && u.born <= t && (u.fell === null || u.fell > t) && (u.helm === null || u.helm.t0 > t));
      const full = alive.filter((u) => at(u.charge, t)?.on === true).length;
      const ups = alive.reduce((n, u) => n + (at(u.up, t)?.n ?? 0), 0);
      if (alive.length !== facts[side]?.[0] || full !== facts[side]?.[1] || ups !== f.virtual_left[side])
        wrong.push(`${story.key} tick ${String(i)} side ${String(side)}: ${String(alive.length)}/${String(full)}+${String(ups)} for ${String(facts[side])}+${String(f.virtual_left[side])}`);
    }
  });
  return wrong;
}

/** The last entry of a list of changes at `t`. */
export function at<T extends { t: number }>(list: readonly T[], t: number): T | undefined {
  let found: T | undefined;
  for (const x of list) if (x.t <= t) found = x;
  return found;
}
