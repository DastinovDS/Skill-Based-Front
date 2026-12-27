/**
 * What happens to every single unit of a fight, from the facts player 0 is sent (`FightView`, the fight
 * events, the figures on the roads) and nothing else. The view gives numbers by side; which unit of a
 * side shoots, burns or falls is chosen here by the drill of a variant, so that the numbers of the view
 * hold at every tick (`check()`).
 *
 * A story is a list of keys per unit: "from tick t0 to t1 it goes to this spot", plus the ticks at which
 * its charge, its chevrons and its life change, plus the effects (shots, burns, the payment). So a frame
 * is a pure function of the render tick, and pause, step and scrub need nothing special. Every key
 * follows from an event that has come or from `next_round_tick`; nothing looks ahead.
 */
import type { EventMsg, MapFile, SnapshotMsg } from '@client/protocol.gen.ts';
import type { Drill, Slot } from './drills.ts';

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
  /** In the city: `i` of `n` round its middle. */
  | { readonly at: 'yard'; readonly i: number; readonly n: number }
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
  /** The charge from each tick on. */
  readonly charge: { t: number; on: boolean; by: 'start' | 'shot' | 'burn' | 'pay' }[];
  /** The bonus shots it carries from each tick on, and the charge the plains will take. */
  readonly up: { t: number; n: number }[];
  readonly down: { t: number; n: number }[];
  /** The tick it falls. */
  fell: number | null;
  /** The tick it is one with its group again (drawn as the client's helmet from then on). */
  gone: number | null;
}

export type Fx =
  | { readonly kind: 'meet'; readonly t0: number; readonly from: readonly [Unit, Unit]; readonly bonus: readonly [boolean, boolean] }
  | { readonly kind: 'hit'; readonly t0: number; readonly from: Unit; readonly to: Unit; readonly bonus: boolean }
  | { readonly kind: 'burn'; readonly t0: number; readonly unit: Unit }
  | { readonly kind: 'pay'; readonly t0: number; readonly unit: Unit }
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
  after: 6,
  move: 6,
  fall: 6,
  walk: 7,
  pay: 6,
} as const;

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
  readonly over: number;
  /** When the city changes hands on the picture. */
  readonly flip: number | null;
  readonly ending: Ending | null;
  readonly endTick: number | null;
  readonly units: Unit[];
  readonly fx: Fx[];
  /** The largest line-up of each side from each tick on. */
  readonly epochs: { t: number; count: readonly [number, number]; width: readonly [number, number]; rows: readonly [number, number] }[];
  /** Own groups and enemy figures the line-up stands for while they leave: hidden until `over`. */
  readonly hideGroups: readonly string[];
  readonly hideFigures: readonly string[];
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
    private readonly drill: new () => Drill,
  ) {}

  /** The stories of every fight of the film; ticks count from the first snapshot. */
  tell(): Story[] {
    const out: Story[] = [];
    const seen = new Set<string>();
    this.snaps.forEach((s, i) => {
      for (const f of s.view.fights) {
        if (seen.has(f.id)) continue;
        seen.add(f.id);
        out.push(this.fight(f, i));
      }
    });
    // A fight that starts where another has just ended takes the place over.
    return out.map((s) => {
      const after = out.find((o) => o !== s && o.node !== null && o.node === s.node && o.start > s.start);
      return after !== undefined && after.start < s.over ? { ...s, over: after.start } : s;
    });
  }

  private view(i: number): View | undefined {
    return this.snaps[i]?.view;
  }

  private unit(side: Side, born: number, charged: boolean, spot: Spot): Unit {
    return {
      id: this.next++,
      side,
      born,
      keys: [{ t0: born - 1, t1: born, spot }],
      charge: [{ t: born, on: charged, by: 'start' }],
      up: [{ t: born, n: 0 }],
      down: [{ t: born, n: 0 }],
      fell: null,
      gone: null,
    };
  }

  private fight(first: Fight, i0: number): Story {
    const zero = (this.snaps[0] as SnapshotMsg).tick;
    const start = first.start_tick - zero;
    const under = start < 0 || i0 === 0;
    const drills: [Drill, Drill] = [new this.drill(), new this.drill()];
    const units: Unit[] = [];
    const fx: Fx[] = [];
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
        count: [drills[0].units.length, drills[1].units.length],
        width: [drills[0].width, drills[1].width],
        rows: [drills[0].depth, drills[1].depth],
      });
    };
    const setUps = (side: Side, t: number, n: number): void => {
      const ups = drills[side].carry(n);
      for (const u of drills[side].units) {
        const now = ups.get(u) ?? 0;
        if (now !== (u.up[u.up.length - 1]?.n ?? 0)) u.up.push({ t, n: now });
      }
    };
    const chargedNow = (u: Unit): boolean => u.charge[u.charge.length - 1]?.on === true;
    const isDown = (u: Unit): boolean => (u.down[u.down.length - 1]?.n ?? 0) > 0;

    const join = (side: Side, i: number, n: number, c: number, from: Spot): void => {
      const fresh: Unit[] = [];
      for (let k = 0; k < n; k++) fresh.push(this.unit(side, i, k < c, from));
      units.push(...fresh);
      drills[side].join(fresh, chargedNow);
      count[side] += n;
      charged[side] += c;
    };

    let end: Story['endTick'] = null;
    let ending: Ending | null = null;
    let over = Infinity;
    let flip: number | null = null;
    const hideGroups: string[] = [];
    const hideFigures: string[] = [];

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
          join(0, i, n, c, r === null ? (where === null ? { at: 'centre' } : { at: 'road', road: where }) : { at: 'road', road: mouth(r) });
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
          join(1, i, more, c, home);
          came.push(1);
        }
        if (came.length > 0) {
          for (const side of SIDES) drills[side].open(chargedNow);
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
            drills[side].spent(u, chargedNow);
            settle(side, t + BEAT.burn, BEAT.move);
          }
        }
        if ((burned[0] ?? 0) + (burned[1] ?? 0) > 0) t += fires ? BEAT.burnLead : BEAT.burn + BEAT.move;
        done = t;
        if (fires) {
          const shooter: (Unit | undefined)[] = [undefined, undefined];
          const bonus: [boolean, boolean] = [false, false];
          for (const side of SIDES) {
            if ((shots[side] ?? 0) === 0) continue;
            shooter[side] = drills[side].next(chargedNow, isDown);
            bonus[side] = (virtual[side] ?? 0) > 0;
          }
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
              u.charge.push({ t: t + 0.6, on: false, by: 'shot' });
              charged[side]--;
              drills[side].readied(null);
              drills[side].spent(u, chargedNow);
            }
            settle(side, t + BEAT.after, BEAT.move);
            if ((losses[other] ?? 0) > 0 && shooter[other] === undefined) {
              const victim = drills[other].victim(u, chargedNow);
              if (victim !== undefined) {
                fx.push({ kind: 'hit', t0: t, from: u, to: victim, bonus: bonus[side] });
                victim.fell = t + BEAT.hit;
                drills[other].remove(victim);
                count[other]--;
                settle(other, t + BEAT.hit + 3, BEAT.move);
              }
            }
          }
          done = t + ((losses[0] ?? 0) + (losses[1] ?? 0) > 0 ? BEAT.hit + 4 : BEAT.after);
        }
      }

      // 3. Units that left after the round: a defender caught at the gate goes on (DEC-37).
      if (now !== undefined) {
        const ownNow = view.groups.filter((g) => now.groups.includes(g.id));
        const left0 = count[0] - ownNow.reduce((n, g) => n + g.units, 0);
        if (left0 > 0) {
          const g = [...groupsIn.keys()].map((id) => view.groups.find((x) => x.id === id)).find((x) => x !== undefined && !now.groups.includes(x.id));
          const c = charged[0] - ownNow.reduce((n, x) => n + x.charged, 0);
          this.leave(drills[0], left0, c, done, g === undefined ? null : { group: g.id }, i, chargedNow, hideGroups, hideFigures);
          count[0] -= left0;
          charged[0] -= c;
          drills[0].spent(null, chargedNow);
          settle(0, done + 1, BEAT.move);
        }
        const left1 = count[1] - now.enemy_units;
        if (left1 > 0) {
          const c = charged[1] - now.enemy_charged;
          const figure = this.newFigure(view, before, first)[0];
          this.leave(drills[1], left1, c, done, figure === undefined ? null : { figure: figure.id }, i, chargedNow, hideGroups, hideFigures);
          count[1] -= left1;
          charged[1] -= c;
          drills[1].spent(null, chargedNow);
          settle(1, done + 1, BEAT.move);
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
        const T = done + 1;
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
        const goHome = (side: Side, t: number, ticks: number): number => {
          let last = t;
          const team = [...drills[side].units];
          const groups = side === 0 ? [...groupsIn.keys()].flatMap((id) => view.groups.filter((g) => g.id === id)).map((g) => ({ id: g.id, units: g.units, charged: g.charged, own: true })) : this.newFigure(view, before, first).map((g) => ({ id: g.id, units: g.units ?? 0, charged: g.charged ?? 0, own: false }));
          for (const g of groups) {
            (g.own ? hideGroups : hideFigures).push(g.id);
            const track: (OnRoad | null)[] = this.snaps.map((s, j) => (j < i ? null : g.own ? roadOf(this.map, s.view, g.id) : figureOf(s.view, g.id)));
            const road0 = track[i] ?? null;
            const mine = team.splice(0, g.units === 0 ? team.length : g.units);
            mine.forEach((u, k) => {
              const t0 = t + k * 0.5;
              u.keys.push({ t0, t1: t0 + ticks, spot: road0 === null ? { at: 'centre' } : { at: 'road', road: road0, track } });
              last = Math.max(last, t0 + ticks);
            });
            // They close into one helmet: nobody is gone before the last one is there.
            for (const u of mine) u.gone = last;
          }
          // Nobody told where they went (a group that died on the way, a figure in the fog): they fade.
          for (const u of team) u.fell = t;
          return last;
        };
        const stay = (side: Side, t: number): number => {
          let last = t;
          drills[side].units.forEach((u, k) => {
            const t0 = t + k * 0.4;
            u.keys.push({ t0, t1: t0 + BEAT.walk, spot: { at: 'centre' } });
            last = Math.max(last, t0 + BEAT.walk);
          });
          for (const u of drills[side].units) u.gone = last;
          return last;
        };
        for (const side of SIDES) drills[side].readied(null);
        if (node === null || (attacker === null && !captured)) {
          over = Math.max(goHome(0, T, BEAT.walk + 2), goHome(1, T, BEAT.walk + 2));
          fx.push({ kind: 'verdict', t0: T, result: ending });
        } else if (taker !== null && (ending === 'captured' || ending === 'unpaid')) {
          const team = drills[taker].inOrder(chargedNow);
          team.forEach((u, k) => {
            const t0 = T + k * 0.5;
            u.keys.push({ t0, t1: t0 + BEAT.walk, spot: { at: 'yard', i: k, n: team.length } });
          });
          const inside = T + BEAT.walk + (team.length - 1) * 0.5;
          if (ending === 'captured') {
            const payer = team.find(chargedNow);
            const cost = payer !== undefined && this.paid(view, taker, node, charged[taker], groupsIn);
            let t = inside + 1;
            if (cost && payer !== undefined) {
              fx.push({ kind: 'pay', t0: t, unit: payer });
              payer.charge.push({ t: t + 0.6, on: false, by: 'pay' });
              charged[taker]--;
              flip = t + 3;
              t += BEAT.pay;
            } else flip = t;
            over = stay(taker, t + 1);
          } else {
            fx.push({ kind: 'owe', t0: inside });
            over = goHome(taker, inside + 10, BEAT.walk + 3);
          }
          // Caught defenders on their road when the city falls: they go on.
          const rest = (1 - taker) as Side;
          if (drills[rest].units.length > 0) over = Math.max(over, goHome(rest, T, BEAT.walk));
        } else {
          const defender = (1 - (attacker ?? 1)) as Side;
          over = stay(defender, T + 1);
          if (alive[1 - defender] === true) over = Math.max(over, goHome((1 - defender) as Side, T, BEAT.walk + 3));
          fx.push({ kind: 'verdict', t0: T, result: ending });
        }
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
      fx,
      epochs,
      hideGroups,
      hideFigures,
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

  private leave(
    drill: Drill,
    n: number,
    c: number,
    t: number,
    who: { group?: string; figure?: string } | null,
    i: number,
    charged: (u: Unit) => boolean,
    hideGroups: string[],
    hideFigures: string[],
  ): void {
    const full = drill.units.filter(charged);
    const empty = drill.units.filter((u) => !charged(u));
    const go = [...full.slice(0, c), ...empty.slice(0, n - c)];
    if (who === null) {
      // Nobody left: a crowded city lost them (DEC-22), or they are out of sight. The empty ones fall.
      for (const u of go) {
        drill.remove(u);
        u.fell = t;
      }
      return;
    }
    const track = this.snaps.map((s, j) =>
      j < i ? null : who.group !== undefined ? roadOf(this.map, s.view, who.group) : figureOf(s.view, who.figure ?? ''),
    );
    if (who?.group !== undefined) hideGroups.push(who.group);
    if (who?.figure !== undefined) hideFigures.push(who.figure);
    const road = track[i] ?? null;
    for (const u of go) {
      drill.remove(u);
      u.keys.push({ t0: t, t1: t + BEAT.walk, spot: road === null ? { at: 'centre' } : { at: 'road', road, track } });
      u.gone = t + BEAT.walk;
    }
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
  a.x === b.x && a.row === b.row && a.up === b.up && a.duel === b.duel;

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
      const alive = story.units.filter((u) => u.side === side && u.born <= t && (u.fell === null || u.fell > t) && (u.gone === null || u.gone > t));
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
