/**
 * Tells the stories of the fights (`lineStory.ts`) from the frames of a match or a replay as they come
 * (#1077). A tick may bring an arrival, a round and an end at once; they are told in that order.
 *
 * - A new snapshot brings who stands in a fight; the events bring the rounds and the end at their own
 *   ticks, also between the two snapshots a second of a replay (`RenderFrame.next` is the later one).
 * - Whatever the events did not say (a lost connection, skipped snapshots) is set right from the numbers of the
 *   next snapshot: they always win.
 * - A step back or a jump starts over. A replay can show what came before (`Past`): the fights under way
 *   are told again from their beginning, so they stand as if they had been watched (#1136). After a
 *   reconnect nobody can: a fight then is told from its present state, without an opening.
 * - Who comes up a road to a fight that goes on is held back before the lines (`Story.waiting`).
 * - An ending follows what comes next: a new order or a departure cuts it, a new fight takes it over.
 * - Who was thrown back is followed on its way home (`BounceTurns`, #1160), longer than its story lasts.
 *
 * Pure: no PixiJS, no clock of its own.
 */
import {
  EDGE_LENGTH,
  type RenderEnemy,
  type RenderFrame,
  type RenderGroup,
} from '../net/interpolate.ts';
import type { EventMsg, MapFile, PlayerId, SnapshotMsg } from '../protocol.gen.ts';
import { BounceTurns, type Bounce } from './bounceTurns.ts';
import { fallenGone } from './fallenLayout.ts';
import { plateText } from './figureLayout.ts';
import { Drill, type Slot } from './lineDrill.ts';
import {
  PLAYERS,
  factsOf,
  foeOf,
  roundOfEvent,
  type ByPlayer,
  type Facts,
  type FightFact,
  type FigureFact,
  type OnRoad,
  type RoundFact,
} from './lineFacts.ts';
import {
  BEAT,
  CAPITAL_BEAT,
  bonusOf,
  isCharged,
  roadOf,
  type Ending,
  type Fx,
  type Helm,
  type Hold,
  type Key,
  type Mover,
  type Spot,
  type Story,
  type Unit,
  type Waiting,
} from './lineStory.ts';

/** A jump of the picture further than this starts over, ticks (`JUMP_STEP_S`). */
const JUMP_TICKS = 20;
/**
 * How far from its city a group that goes back takes over from its helmet, world units: until then the
 * helmet is ahead of it and waits on the road, so nobody walks towards the city first.
 */
export const AWAY = 104;
/** The marks of a round are over this long after it. */
const RECENT_TICKS = 12;
/** A figure this close to the city has just left it, thousandths of the road. */
const LEAVING = 200;

/**
 * How far back a jump of a replay goes to tell the fights again, ticks: the ends still played out and
 * the fallen of a fight that is over (8 s), and at most this much for fights one after another. `home`: the
 * end of a fight somebody may still walk home from (the longest road of the pool takes 163), looked for every
 * `step`.
 */
const RETELL = { least: 80, most: 1200, home: 240, step: 40 } as const;

/** What a source that knows the whole match shows at an earlier tick (`RenderSource.past`). */
export type Past = (
  tick: number,
) => { readonly frame: RenderFrame; readonly events: readonly EventMsg[] } | null;

/** What the teller keeps of a story beside it. */
interface Desk {
  /** The latest view of the fight. */
  fight: FightFact;
  /** The tick of the last round told. */
  told: number;
  /** The round somebody has stepped forward for. */
  readied: number;
}

const same = (a: Slot, b: Slot): boolean =>
  a.x === b.x && a.row === b.row && a.up === b.up && a.back === b.back;

const FIGHT_EVENTS: ReadonlySet<string> = new Set(['fight_started', 'fight_round', 'fight_ended']);

export class LineTeller {
  private told: Story[] = [];
  /** Over, but their fallen still lie there (#1110). */
  private past: Story[] = [];
  private readonly desks = new Map<Story, Desk>();
  /** Fights already told or over: an id is told once. */
  private readonly seen = new Set<string>();
  private movers: Mover[] = [];
  private nextUnit = 0;
  /** The last tick whose events were told, the last snapshot and the clock of the last frame. */
  private done = -1;
  private base: SnapshotMsg | null = null;
  private facts: Facts | null = null;
  private ahead: Facts | null = null;
  private clock = -Infinity;
  /** The clock is this much ahead of the ticks. */
  private shift = 0;
  /** The road each attack came by, by fight: a reconnect finds it again. */
  private readonly cameBy = new Map<string, number>();
  private readonly turns: BounceTurns;

  constructor(
    private readonly map: MapFile,
    private readonly me: PlayerId,
  ) {
    this.turns = new BounceTurns(map);
  }

  /** The stories on the picture, the oldest first. */
  get stories(): readonly Story[] {
    return this.told;
  }

  /** The fights that are over but for their fallen, the oldest first. */
  get lying(): readonly Story[] {
    return this.past;
  }

  /** Who was thrown back and is on its way home (#1160), the oldest first. */
  get bounces(): readonly Bounce[] {
    return this.turns.list();
  }

  /** The clock of the frame told last. */
  get now(): number {
    return this.clock;
  }

  /** `past`: what the source can show of earlier ticks, for a jump; a match has none. */
  update(frame: RenderFrame, events: readonly EventMsg[], past?: Past): void {
    if (past !== undefined && this.jumps(frame)) this.retell(frame, past);
    const shift = frame.over ?? 0;
    const clock = frame.tick + shift;
    const tick = Math.floor(frame.tick + 1e-6);
    const jumped = this.jumps(frame);
    const ahead = clock >= this.clock;
    this.clock = clock;
    this.shift = shift;
    if (jumped) {
      if (ahead) this.turns.jumped();
      else this.turns.clear();
      this.reset(frame);
    }
    const ownerOf = (id: string): PlayerId => frame.owners?.get(id) ?? this.me;
    const before = this.facts;
    const fresh = frame.base !== this.base;
    if (fresh || before === null) {
      this.base = frame.base;
      this.facts =
        this.ahead?.snapshot === frame.base
          ? this.ahead
          : factsOf(frame.base, this.map, this.me, ownerOf);
    }
    const next = frame.next ?? null;
    if (next !== (this.ahead?.snapshot ?? null))
      this.ahead = next === null ? null : factsOf(next, this.map, this.me, ownerOf);
    const facts = this.facts as Facts;

    const due = events.filter(
      (e) => e.tick > this.done && e.tick <= tick && FIGHT_EVENTS.has(e.kind),
    );
    const ticks = new Set(due.map((e) => e.tick));
    // A snapshot sent again is of a tick already told: it knows nothing of what the events said since.
    if (fresh && !jumped && facts.tick > this.done) ticks.add(facts.tick);
    for (const t of [...ticks].sort((a, b) => a - b)) {
      const here = due.filter((e) => e.tick === t);
      // Between two snapshots of a replay the later one says what the events have led to.
      const on = t <= facts.tick;
      this.step(t, on ? facts : (this.ahead ?? facts), on ? (before ?? facts) : facts, here, on);
    }
    this.done = Math.max(tick, facts.tick);
    this.follow(frame);
    this.hold(frame);
    this.stepForward();
    this.settleHelms();
    this.turns.update(frame, clock);
    this.prune();
  }

  /** The picture does not go on from where it was: the first frame, a step back, a jump. */
  private jumps(frame: RenderFrame): boolean {
    return (
      this.base === null ||
      frame.tick + (frame.over ?? 0) < this.clock - 1e-6 ||
      frame.base.tick < this.base.tick ||
      Math.floor(frame.tick + 1e-6) - this.done > JUMP_TICKS
    );
  }

  /**
   * After a jump of a replay: tells what led to `frame` tick by tick, from before the first of the fights
   * that are on the picture there.
   */
  private retell(frame: RenderFrame, past: Past): void {
    const to = Math.floor(frame.tick + 1e-6);
    const least = Math.max(0, to - RETELL.most);
    const first = Math.min(earliest(frame), this.thrownBack(frame, past, to));
    let from = Math.max(least, Math.min(to - RETELL.least, first - 1));
    // The fights of that moment may have begun earlier still.
    for (;;) {
      const there = past(from);
      const before = there === null ? from : Math.max(least, earliest(there.frame) - 1);
      if (before >= from) break;
      from = before;
    }
    this.base = null;
    this.clock = -Infinity;
    this.turns.clear();
    for (let tick = from; tick < to; tick++) {
      const there = past(tick);
      if (there !== null) this.update(there.frame, there.events);
    }
  }

  /**
   * The first of the fights that somebody on a road of `frame` may be going home from: a long way home
   * lasts longer than anything else a fight leaves behind.
   */
  private thrownBack(frame: RenderFrame, past: Past, to: number): number {
    const roads = new Set([
      ...frame.enemies.map((e) => e.edge),
      ...frame.groups.flatMap((g) => (g.location.kind === 'edge' ? [g.location.edge] : [])),
    ]);
    const near = (e: EventMsg): boolean => {
      const { node, edge } = e.data;
      return [...roads].some((road) => {
        const ends = this.map.edges[road];
        return road === edge || (node != null && (ends?.a === node || ends?.b === node));
      });
    };
    let first = to;
    if (roads.size === 0) return first;
    // A source hands out only the latest events of a tick, so it is asked in steps.
    for (let tick = to; tick >= Math.max(0, to - RETELL.home); tick -= RETELL.step)
      for (const e of past(tick)?.events ?? [])
        if (e.kind === 'fight_ended' && e.tick < first && near(e)) first = e.tick;
    return first;
  }

  /** Forgets everything; the fights of the snapshot are told as under way. */
  private reset(frame: RenderFrame): void {
    this.told = [];
    this.past = [];
    this.desks.clear();
    this.seen.clear();
    this.movers = [];
    this.base = frame.base;
    this.ahead = null;
    this.facts = factsOf(frame.base, this.map, this.me, (id) => frame.owners?.get(id) ?? this.me);
    this.done = frame.base.tick;
    for (const fight of this.facts.fights.values()) this.resume(fight, this.facts);
  }

  /** A fight met in the middle: what its last round (or the contact) does is still to be seen. */
  private resume(fight: FightFact, now: Facts): void {
    const { start_tick: start, last_round: last } = fight.wire;
    const young = now.tick - start < JUMP_TICKS && (last === null || last.tick === start);
    const recent = last !== null && now.tick - last.tick < RECENT_TICKS;
    const round = young || recent ? last : null;
    const tick = young ? start : round === null ? now.tick : round.tick - 1;
    const story = this.open(fight, now, null, round, tick, !young);
    this.seal(story.epochs[0]?.t ?? story.start);
    if (round === null) return;
    const desk = this.desks.get(story);
    if (desk !== undefined) desk.told = round.tick;
    this.round(story, round, round.tick + this.shift, false);
  }

  // --- One tick -----------------------------------------------------------------------------------------

  private step(
    tick: number,
    now: Facts,
    before: Facts,
    events: readonly EventMsg[],
    snapshot: boolean,
  ): void {
    const of = (id: string, kind: string): EventMsg | undefined =>
      events.find((e) => e.kind === kind && e.data['fight'] === id);
    for (const fight of now.fights.values()) {
      const { id, last_round: last } = fight.wire;
      if (this.seen.has(id) || fight.wire.start_tick > tick) continue;
      const event = of(id, 'fight_round');
      const round = event === undefined ? null : roundOfEvent(event);
      this.open(
        fight,
        now,
        before,
        round ?? (last !== null && last.tick <= tick ? last : null),
        tick,
      );
    }
    for (const story of this.told) {
      const desk = this.desks.get(story);
      if (desk === undefined || story.end !== null) continue;
      const fight = now.fights.get(story.key);
      const event = of(story.key, 'fight_round');
      const ended = of(story.key, 'fight_ended');
      if (!snapshot && event === undefined && ended === undefined) continue;
      let round: RoundFact | null = event === undefined ? null : roundOfEvent(event);
      const last = fight?.wire.last_round ?? null;
      if (round === null && last !== null && last.tick > desk.told && last.tick <= tick)
        round = last;
      if (round !== null && round.tick <= desk.told) round = null;
      if (fight !== undefined) {
        this.arrivals(story, fight, now, before, round, tick + this.shift);
        desk.fight = fight;
      }
      const over = ended !== undefined || (fight === undefined && snapshot);
      let done = tick + this.shift;
      if (round !== null) {
        desk.told = round.tick;
        done = this.round(story, round, tick + this.shift, over);
      }
      if (over) this.finish(story, desk, now, before, ended ?? null, tick + this.shift, done);
      else if (fight !== undefined) this.agree(story, fight, now, before, done);
    }
    if (snapshot) this.interrupt(now, before);
    this.seal(tick + this.shift);
  }

  /**
   * The line-ups that stand at an arrival of `t` when another looks for its ground: of two in the same
   * tick the one with the larger key gives way.
   */
  private seal(t: number): void {
    for (const s of this.told) {
      const e = s.epochs.at(-1);
      if (e?.t !== t) continue;
      e.beside = this.told.flatMap((o) => {
        if (o === s || o.calm < t) return [];
        const epoch = o.epochs.findLastIndex((x) => x.t < t || (x.t === t && o.key < s.key));
        return epoch < 0 ? [] : [{ story: o, epoch }];
      });
    }
  }

  /** A fight that has begun, or that is met in the middle (`before` is `null`). */
  private open(
    fight: FightFact,
    now: Facts,
    before: Facts | null,
    round: RoundFact | null,
    tick: number,
    under = false,
  ): Story {
    const { wire } = fight;
    const t = tick + this.shift;
    this.seen.add(wire.id);
    const drills: ByPlayer<Drill<Unit>> = [new Drill(isCharged), new Drill(isCharged)];
    const story: Story = {
      key: wire.id,
      node: wire.node,
      edge: wire.edge,
      point: wire.point,
      attacker: wire.attacker,
      outer: this.outerOf(fight, now, before),
      road: wire.node === null ? wire.edge : null,
      start: under ? Math.min(t, wire.start_tick + this.shift) - BEAT.open : t,
      under,
      units: [],
      drills,
      fx: [],
      helms: [],
      epochs: [],
      rounds: [],
      fallen: [],
      lastShot: null,
      cleared: Infinity,
      ending: null,
      end: null,
      endTick: Infinity,
      gone: Infinity,
      taken: new Set(),
      waiting: new Map(),
      free: Infinity,
      was: null,
      flip: null,
      calm: Infinity,
      over: Infinity,
    };
    // A fight that starts where another has just ended takes the place over, from where its helmet is.
    const last =
      wire.node === null
        ? undefined
        : this.told.filter((s) => s.node === wire.node && s.end !== null && s.calm > t).at(-1);
    if (last !== undefined) {
      last.calm = t;
      if (last.flip !== null) last.flip = Math.min(last.flip, t);
      for (const h of last.helms)
        if (h.keys.at(-1)?.spot.at === 'centre') h.gone = Math.min(h.gone, t);
    }
    // The ground is the new fight's: who fell there before is gone at once.
    for (const s of [...this.told, ...this.past])
      if (s.node === wire.node && s.edge === wire.edge) s.cleared = Math.min(s.cleared, t);
    // A helmet on its way whose group is in the next fight already gives it up to it.
    for (const s of this.told)
      for (const h of s.helms)
        if (h.mover !== null && wire.groups.includes(h.mover.id)) h.gone = Math.min(h.gone, t);
    const desk: Desk = {
      fight,
      told: under ? (wire.last_round?.tick ?? wire.start_tick) : wire.start_tick - 1,
      readied: -1,
    };
    this.desks.set(story, desk);
    this.told.push(story);
    if (under) story.road ??= this.cameBy.get(wire.id) ?? null;
    this.arrivals(story, fight, now, before, round, t, last);
    story.road ??= this.anyRoad(story, now);
    if (story.road !== null) this.cameBy.set(wire.id, story.road);
    return story;
  }

  /** The side that stands outside: the attacker of a city; on a road who came from its end `b`. */
  private outerOf(fight: FightFact, now: Facts, before: Facts | null): PlayerId {
    const { wire } = fight;
    if (wire.node !== null) return wire.attacker ?? foeOf(this.me);
    for (const id of wire.groups) {
      const g = now.groups.get(id);
      if (g?.road != null) return g.road.fromB ? g.owner : foeOf(g.owner);
    }
    for (const f of (before ?? now).figures.values())
      if (f.edge === wire.edge) return f.towardB ? this.me : foeOf(this.me);
    return foeOf(this.me);
  }

  // --- 1. Who comes in --------------------------------------------------------------------------------

  private arrivals(
    story: Story,
    fight: FightFact,
    now: Facts,
    before: Facts | null,
    round: RoundFact | null,
    t: number,
    last?: Story,
  ): void {
    const came: PlayerId[] = [];
    for (const side of PLAYERS) {
      const units = story.drills[side].units;
      // The numbers before the round of this tick.
      const n = fight.units[side] + (round?.losses[side] ?? 0) - units.length;
      const c =
        fight.charged[side] +
        (round?.spent[side] ?? 0) +
        (round?.burned[side] ?? 0) -
        units.filter(isCharged).length;
      const ids = fight.ids[side];
      const fresh = (ids ?? []).filter((id) => !story.taken.has(id));
      if (n > 0 && (fresh.length > 0 || ids === null)) {
        const teams =
          ids === null
            ? this.strangers(story, side, now, before, n, t)
            : this.newcomers(story, side, fresh, now, before, n, t);
        this.join(story, side, teams, Math.max(0, Math.min(n, c)), t, last);
        came.push(side);
      }
      for (const id of ids ?? []) story.taken.add(id);
    }
    if (came.length === 0) return;
    story.epochs.push({
      t,
      places: [[...story.drills[0].ground], [...story.drills[1].ground]],
      view: now.snapshot.view,
      beside: [],
    });
    for (const side of PLAYERS) {
      const left = fight.wire.virtual_left[side] + (round?.virtual[side] ?? 0);
      this.carry(story, side, left, t);
      for (let k = 0; k < (round?.burned[side] ?? 0); k++) {
        const u = story.drills[side].weakest();
        if (u !== undefined && (u.down.at(-1)?.n ?? 0) === 0) u.down.push({ t, n: 1 });
      }
    }
    const instant = story.under && story.epochs.length === 1;
    for (const side of PLAYERS)
      this.settle(
        story,
        side,
        t,
        instant ? 0 : BEAT.open,
        came.includes(side) && !instant ? BEAT.stagger : 0,
      );
  }

  /** The groups the view names: each a team of its own, from the road it came by. */
  private newcomers(
    story: Story,
    side: PlayerId,
    ids: readonly string[],
    now: Facts,
    before: Facts | null,
    n: number,
    t: number,
  ): Team[] {
    let left = n;
    const teams = ids.flatMap((id): Team[] => {
      const g = now.groups.get(id);
      if (g === undefined || left <= 0) return [];
      const was = before?.groups.get(id);
      const units = Math.min(left, was?.units ?? g.units);
      left -= units;
      const road = was?.road ?? null;
      if (road !== null && side === story.outer) story.road ??= road.edge;
      const spot: Spot =
        this.waited(id, t) ??
        (road !== null
          ? { at: 'road', road: this.mouth(story, road) }
          : g.road !== null
            ? { at: 'road', road: g.road }
            : side === story.attacker
              ? this.unseen(story, side, now, units, t)
              : { at: 'centre' });
      return [{ team: id, units, spot }];
    });
    const main = teams[0];
    // A group that has already fallen in this tick is in the numbers but not in the view any more.
    if (left > 0 && main !== undefined) teams[0] = { ...main, units: main.units + left };
    return teams;
  }

  /**
   * The side the view gives only numbers of: by the figures that were walking in and are gone now, the
   * nearest first; the last of them brings whoever is left of the number.
   */
  private strangers(
    story: Story,
    side: PlayerId,
    now: Facts,
    before: Facts | null,
    units: number,
    t: number,
  ): Team[] {
    const figures = before === null ? [] : this.arrivedFigures(story, now, before);
    if (figures.length > 0) {
      if (side === story.outer) story.road ??= figures[0]?.edge ?? null;
      let left = units;
      return figures.flatMap((figure, i): Team[] => {
        const behind = figures.length - 1 - i;
        const share = figure.units ?? Math.ceil(left / (behind + 1));
        const n = behind === 0 ? left : Math.min(left, share);
        left -= n;
        story.taken.add(figure.id);
        const road = this.mouth(story, figure);
        const spot: Spot = this.waited(figure.id, t) ?? { at: 'road', road };
        return n <= 0 ? [] : [{ team: roadTeam(road.edge), units: n, spot }];
      });
    }
    const first = story.epochs.length === 0;
    // Nobody was seen to come: a defender was in the city, or has come through it.
    if (story.attacker !== null && side !== story.attacker)
      return [{ team: first ? 'home' : 'help', units, spot: { at: 'centre' } }];
    const spot = this.unseen(story, side, now, units, t);
    const road = roadOf(spot);
    return [{ team: road === null ? 'home' : roadTeam(road.edge), units, spot }];
  }

  /** The enemy figures that were walking into the place and are gone now, the nearest first. */
  private arrivedFigures(story: Story, now: Facts, before: Facts): FigureFact[] {
    const came: { readonly figure: FigureFact; readonly left: number }[] = [];
    for (const figure of before.figures.values()) {
      if (now.figures.has(figure.id)) continue;
      const left = this.leftOf(story, figure.edge, figure.towardB, figure.pos);
      if (left !== null) came.push({ figure, left });
    }
    came.sort((a, b) => a.left - b.left);
    return came.filter((c, i) => i === 0 || c.left <= LEAVING).map((c) => c.figure);
  }

  /** How far a piece on `edge` that walks towards its end `b` (or `a`) has to go to the place; `null`: it does not go there. */
  private leftOf(story: Story, edge: number, toB: boolean, pos: number): number | null {
    if (story.node === null) {
      const point = (story.point ?? EDGE_LENGTH) / 2;
      const left = toB ? point - pos : pos - point;
      return edge === story.edge && left > -LEAVING ? left : null;
    }
    const e = this.map.edges[edge];
    if ((toB ? e?.b : e?.a) !== story.node) return null;
    return toB ? EDGE_LENGTH - pos : pos;
  }

  /** The end of a road at the place: where a group stands that has just come in by it. */
  private mouth(story: Story, road: OnRoad): OnRoad {
    const { node } = story;
    const edge = this.map.edges[road.edge];
    if (node === null || edge === undefined || (edge.a !== node && edge.b !== node))
      return { edge: road.edge, pos: road.pos };
    return { edge: road.edge, pos: edge.a === node ? 0 : EDGE_LENGTH };
  }

  /** Somebody came unseen: by the road of the fight, else by one from a node of its own. */
  private guess(story: Story, now: Facts): Spot {
    if (story.edge !== null)
      return { at: 'road', road: { edge: story.edge, pos: (story.point ?? EDGE_LENGTH) / 2 } };
    const edge = story.road ?? this.anyRoad(story, now);
    if (edge === null) return { at: 'centre' };
    return { at: 'road', road: this.mouth(story, { edge, pos: 0 }) };
  }

  /** The place where somebody waited who joins at `t`; `null`: nobody of this id did. */
  private waited(id: string, t: number): Spot | null {
    const holds = this.told.flatMap((story): Hold[] => {
      const walker = story.waiting.get(id);
      return walker === undefined ? [] : [{ story, walker }];
    });
    if (holds.length === 0) return null;
    for (const { walker } of holds) {
      walker.gone = Math.min(walker.gone, t);
      walker.how = 'joined';
    }
    return { at: 'wait', holds, t };
  }

  /** Somebody joins a fight that nobody saw come: from where it would have waited on the road of its side. */
  private unseen(story: Story, side: PlayerId, now: Facts, units: number, t: number): Spot {
    const spot = this.guess(story, now);
    if (spot.at !== 'road' || story.epochs.length === 0) return spot;
    const { edge, pos } = spot.road;
    const toB = story.node === null ? side !== story.outer : this.map.edges[edge]?.b === story.node;
    const walker: Waiting = {
      id: '',
      side,
      edge,
      toB,
      fromA: toB,
      since: -Infinity,
      gone: t,
      how: 'joined',
      pos,
      units,
      plate: null,
      figure: false,
      piece: null,
    };
    return { at: 'wait', holds: [{ story, walker }], t };
  }

  /** The road the attack most likely came by: from a node of the side outside, else any. */
  private anyRoad(story: Story, now: Facts): number | null {
    if (story.node === null) return story.edge;
    let any: number | null = null;
    for (const [id, e] of this.map.edges.entries()) {
      if (e.a !== story.node && e.b !== story.node) continue;
      any ??= id;
      const far = e.a === story.node ? e.b : e.a;
      if (now.snapshot.view.nodes[far]?.owner === story.outer) return id;
    }
    return any;
  }

  private join(
    story: Story,
    side: PlayerId,
    teams: readonly Team[],
    charged: number,
    t: number,
    last: Story | undefined,
  ): void {
    let c = charged;
    const fresh: Unit[] = [];
    for (const { team, units, spot } of teams) {
      // The garrison of a fight that was hardly over comes from where its helmet is.
      const helm =
        spot.at === 'centre' ? last?.helms.find((h) => h.side === side && !h.lost) : undefined;
      const from: Spot =
        helm === undefined || last === undefined ? spot : { at: 'helm', story: last, helm, t };
      for (let k = 0; k < units; k++) {
        fresh.push({
          id: this.nextUnit++,
          side,
          born: t,
          team,
          keys: [{ t0: t - 1, t1: t, spot: from }],
          charge: [{ t, on: c > 0, by: 'view' }],
          up: [{ t, n: 0 }],
          down: [{ t, n: 0 }],
          fell: null,
          helm: null,
        });
        c--;
      }
    }
    story.units.push(...fresh);
    story.drills[side].join(fresh);
  }

  private carry(story: Story, side: PlayerId, n: number, t: number): void {
    const drill = story.drills[side];
    drill.carry(n);
    for (const u of drill.units)
      if (drill.bonusOf(u) !== bonusOf(u)) u.up.push({ t, n: drill.bonusOf(u) });
  }

  /** Writes a key for every unit whose place the drill has changed. */
  private settle(story: Story, side: PlayerId, t0: number, ticks: number, stagger = 0): void {
    const drill = story.drills[side];
    const epoch = story.epochs.length - 1;
    let n = 0;
    for (const u of drill.units) {
      const slot = drill.slotOf(u);
      const last = u.keys.at(-1);
      if (last?.spot.at === 'slot' && last.spot.epoch === epoch && same(last.spot.slot, slot))
        continue;
      const t = Math.max(t0 + n * stagger, last?.t0 ?? 0);
      u.keys.push({ t0: t, t1: t + ticks, spot: { at: 'slot', slot, epoch } });
      n++;
    }
  }

  // --- 2. The round -------------------------------------------------------------------------------------

  /** The burn and the shots of a round; returns when the last thing of it is done. */
  private round(story: Story, round: RoundFact, now: number, final: boolean): number {
    const { drills } = story;
    const beat = final && this.isCapital(story) ? CAPITAL_BEAT : BEAT;
    // What is left of an opening comes first: the plains take their charge from units that stand.
    const joined = story.epochs.at(-1)?.t ?? -Infinity;
    let t =
      joined === now && !(story.under && story.epochs.length === 1) ? now + BEAT.open + 1 : now;
    story.rounds.push(now);
    for (const side of PLAYERS) {
      for (let k = 0; k < round.burned[side]; k++) {
        const u =
          drills[side].units.find((x) => isCharged(x) && (x.down.at(-1)?.n ?? 0) > 0) ??
          drills[side].weakest();
        if (u === undefined) continue;
        story.fx.push({ kind: 'burn', t0: t, unit: u });
        u.charge.push({ t: t + 2.4, on: false, by: 'burn' });
        u.down.push({ t, n: 0 });
        drills[side].spent(u);
        this.settle(story, side, t + 3, BEAT.move);
      }
    }
    if (round.shots[0] + round.shots[1] === 0) return t + BEAT.burn;
    if (round.burned[0] + round.burned[1] > 0) t += BEAT.burn + 1;
    const shooter = PLAYERS.map((side) =>
      round.shots[side] > 0 ? (drills[side].next() ?? null) : null,
    );
    const bonus = PLAYERS.map((side) => round.virtual[side] > 0);
    const [a, b] = shooter;
    if (a != null && b != null)
      story.fx.push({
        kind: 'meet',
        t0: t,
        from: [a, b],
        bonus: [bonus[0] === true, bonus[1] === true],
      });
    let hit = false;
    for (const side of PLAYERS) {
      const u = shooter[side];
      if (u == null) continue;
      const foe = foeOf(side);
      const byBonus = bonus[side] === true;
      drills[side].readied(null);
      if (byBonus) {
        drills[side].bonusFired(u);
        u.up.push({ t, n: drills[side].bonusOf(u) });
      } else {
        // The charge leaves, and in the same moment its helmet goes out.
        u.charge.push({ t, on: false, by: 'shot' });
        drills[side].spent(u);
      }
      // After the last shot nobody steps back any more: the survivors close up at once.
      if (!final) this.settle(story, side, t + 2, BEAT.move);
      if (round.losses[foe] === 0 || shooter[foe] != null) continue;
      const victim = drills[foe].victim(drills[side].slotOf(u).x);
      if (victim === undefined) continue;
      story.fx.push({ kind: 'hit', t0: t, from: u, to: victim, bonus: byBonus });
      victim.fell = t + beat.hit;
      story.fallen.push({ unit: victim, t: victim.fell });
      drills[foe].remove(victim);
      hit = true;
    }
    return t + (hit ? beat.hit : beat.after);
  }

  /** Shortly before a round the next shooter of each side steps forward. */
  private stepForward(): void {
    for (const story of this.told) {
      const desk = this.desks.get(story);
      if (desk === undefined || story.end !== null) continue;
      const round = desk.fight.wire.next_round_tick;
      const t = round + this.shift - BEAT.ready;
      if (round <= desk.readied || round <= desk.told || this.clock < t) continue;
      desk.readied = round;
      for (const side of PLAYERS) {
        const u = story.drills[side].next();
        if (u === undefined || story.drills[foeOf(side)].units.length === 0) continue;
        story.drills[side].readied(u);
        this.settle(story, side, t, BEAT.ready - 1);
      }
    }
  }

  // --- 3. What the view says otherwise ----------------------------------------------------------------

  /** Units that left without a shot, and any number the events did not tell: the view is right. */
  private agree(story: Story, fight: FightFact, now: Facts, before: Facts, t: number): void {
    for (const side of PLAYERS) {
      const drill = story.drills[side];
      const left = drill.units.length - fight.units[side];
      if (left > 0) {
        const c = Math.max(0, drill.units.filter(isCharged).length - fight.charged[side]);
        this.leave(
          story,
          side,
          left,
          Math.min(c, left),
          t,
          this.leaver(story, side, fight, now, before),
        );
      }
      let off = drill.units.filter(isCharged).length - fight.charged[side];
      let moved = false;
      while (off > 0) {
        const u = drill.weakest();
        if (u === undefined) break;
        u.charge.push({ t, on: false, by: 'shot' });
        drill.spent(u);
        off--;
        moved = true;
      }
      for (const u of drill.units) {
        if (off >= 0) break;
        if (isCharged(u)) continue;
        u.charge.push({ t, on: true, by: 'view' });
        drill.loaded(u);
        off++;
        moved = true;
      }
      if (moved) this.settle(story, side, t, BEAT.move);
      const carried = drill.units.reduce((n, u) => n + drill.bonusOf(u), 0);
      const virtual = fight.wire.virtual_left[side];
      if (carried !== virtual) this.carry(story, side, virtual, t);
    }
  }

  /** The group (or figure) that has just left a fight that goes on: a defender caught at the gate (DEC-37). */
  private leaver(
    story: Story,
    side: PlayerId,
    fight: FightFact,
    now: Facts,
    before: Facts,
  ): string | null {
    const ids = fight.ids[side];
    if (ids === null) return this.newFigures(story, now, before)[0]?.id ?? null;
    for (const id of story.taken)
      if (!ids.includes(id) && now.groups.get(id)?.owner === side) return id;
    return null;
  }

  private leave(
    story: Story,
    side: PlayerId,
    n: number,
    charged: number,
    t: number,
    id: string | null,
  ): void {
    const drill = story.drills[side];
    const team = drill.units.filter((u) => u.team === id);
    const order = [...team, ...drill.units.filter((u) => !team.includes(u))];
    const go = [
      ...order.filter(isCharged).slice(0, charged),
      ...order.filter((u) => !isCharged(u)).slice(0, n - charged),
    ];
    for (const u of go) drill.remove(u);
    if (id === null) {
      // Nobody is told to have left (a crowded city lost them, DEC-22): they go out where they stand.
      for (const u of go) u.fell = t;
      return;
    }
    const h = this.helm(story, side, t, go, 0, 1, BEAT);
    h.mover = this.mover(id, side);
    const from = h.t1 + BEAT.stand;
    h.keys.push({ t0: from, t1: from + BEAT.walk, spot: { at: 'mover', mover: h.mover } });
  }

  // --- 4. The end ---------------------------------------------------------------------------------------

  private isCapital(story: Story): boolean {
    return story.node !== null && this.map.nodes[story.node]?.capital_of != null;
  }

  private finish(
    story: Story,
    desk: Desk,
    now: Facts,
    before: Facts,
    event: EventMsg | null,
    end: number,
    done: number,
  ): void {
    const { node, attacker, drills } = story;
    const alive = PLAYERS.map((s) => drills[s].units.length > 0);
    const told = event?.data['winner'];
    // Without the event (it was lost with the connection) the snapshot tells who has the city.
    const winner: PlayerId | null =
      told === 0 || told === 1
        ? told
        : event !== null || alive[0] === alive[1]
          ? null
          : alive[0] === true
            ? 0
            : 1;
    const taker = attacker ?? winner;
    const captured =
      event === null
        ? node !== null &&
          taker !== null &&
          now.snapshot.view.nodes[node]?.owner === taker &&
          before.snapshot.view.nodes[node]?.owner !== taker
        : event.data['captured'] === true;
    const ending: Ending =
      node === null
        ? winner === null
          ? 'draw'
          : 'road'
        : captured
          ? 'captured'
          : winner !== null && winner === attacker
            ? 'unpaid'
            : attacker !== null && alive[attacker] === true
              ? 'bounced'
              : winner === null
                ? 'draw'
                : 'held';
    const beat = captured && this.isCapital(story) ? CAPITAL_BEAT : BEAT;
    story.end = end;
    story.free = done + beat.gather + beat.stand;
    story.endTick = end - this.shift;
    story.gone = now.tick;
    story.was = before.snapshot.view;
    story.lastShot = done;
    story.ending = ending;
    for (const side of PLAYERS) drills[side].readied(null);
    const ready = done + beat.gather + beat.stand;
    const inside = ready + beat.walk;
    const walkIn: Key = { t0: ready, t1: inside, spot: { at: 'centre' } };
    const home = (side: PlayerId, t: number, ticks: number, via: readonly Key[] = []): void => {
      this.goHome(story, desk, side, now, before, done, t, ticks, via);
    };
    const say = (fx: Fx): void => {
      story.fx.push(fx);
    };
    // Only the event tells a side that was thrown back from one that could not pay or was called back.
    const thrown = (side: PlayerId): void => {
      if (event === null || side === winner) return;
      this.turns.add(
        story.key,
        story.helms.filter((h) => h.side === side && h.t0 === done),
        ready,
      );
    };

    if (node === null || (attacker === null && !captured)) {
      for (const side of PLAYERS) {
        home(side, ready, BEAT.walk);
        thrown(side);
      }
      say({ kind: 'verdict', t0: done, result: ending });
      story.calm = ready;
      return;
    }
    if (ending === 'captured' && taker !== null) {
      const team = drills[taker].units;
      const c = team.filter(isCharged).length;
      const h = this.helm(story, taker, done, team, 0, 1, beat);
      h.keys.push(walkIn);
      let t = inside + (beat === BEAT ? 0.5 : 0);
      if (c > 0 && paid(now, taker, node, c, story.taken, taker === this.me)) {
        say({ kind: 'pay', t0: t, helm: h });
        h.counts.push({ t, units: team.length, charged: c - 1 });
        story.flip = t + beat.flip;
        t += beat.pay;
      } else story.flip = t;
      h.gone = story.calm = t + 1;
      // Defenders caught on their road when the city falls go on.
      home(foeOf(taker), ready, BEAT.walk);
      return;
    }
    if (ending === 'unpaid' && taker !== null) {
      say({ kind: 'owe', t0: inside });
      story.calm = inside + BEAT.owe + BEAT.walk;
      home(taker, inside + BEAT.owe, BEAT.walk + 1, [walkIn]);
      home(foeOf(taker), ready, BEAT.walk);
      return;
    }
    const defender = foeOf(attacker ?? foeOf(this.me));
    story.calm = ready;
    if (alive[defender] === true) {
      const h = this.helm(story, defender, done, drills[defender].units, 0, 1, BEAT);
      h.keys.push(walkIn);
      h.gone = story.calm = inside;
    }
    home(foeOf(defender), ready, BEAT.walk + 1);
    thrown(foeOf(defender));
    say({ kind: 'verdict', t0: done, result: ending });
  }

  /** The survivors `units` under one helmet at `t`. */
  private helm(
    story: Story,
    side: PlayerId,
    t: number,
    units: readonly Unit[],
    i: number,
    n: number,
    beat: { readonly gather: number },
  ): Helm {
    const h: Helm = {
      side,
      t0: t,
      t1: t + beat.gather,
      units: [...units],
      keys: [{ t0: t - 1, t1: t, spot: { at: 'gather', i, n } }],
      counts: [{ t, units: units.length, charged: units.filter(isCharged).length }],
      mover: null,
      gone: Infinity,
      lost: false,
    };
    for (const u of units) u.helm = h;
    story.helms.push(h);
    return h;
  }

  /** A side gathers, one helmet a group, and goes: by `via` first, then back to where its groups are. */
  private goHome(
    story: Story,
    desk: Desk,
    side: PlayerId,
    now: Facts,
    before: Facts,
    done: number,
    t: number,
    ticks: number,
    via: readonly Key[],
  ): void {
    let rest = [...story.drills[side].units];
    if (rest.length === 0) return;
    const named = desk.fight.ids[side] !== null;
    const groups: { id: string; units: number; road: OnRoad | null }[] = named
      ? [...story.taken].flatMap((id) => {
          const g = now.groups.get(id);
          return g === undefined || g.owner !== side ? [] : [g];
        })
      : this.newFigures(story, now, before).map((f) => ({
          id: f.id,
          units: f.units ?? rest.length,
          road: f,
        }));
    const count = groups.length;
    groups.forEach((g, k) => {
      const team = named ? g.id : g.road === null ? '' : roadTeam(g.road.edge);
      const mine = [
        ...rest.filter((u) => u.team === team),
        ...rest.filter((u) => u.team !== team),
      ].slice(0, k === count - 1 ? rest.length : g.units);
      rest = rest.filter((u) => !mine.includes(u));
      if (mine.length === 0) return;
      const h = this.helm(story, side, done, mine, k, count, BEAT);
      h.mover = this.mover(g.id, side);
      const spot: Spot = g.road === null ? { at: 'centre' } : { at: 'mover', mover: h.mover };
      h.keys.push(...via, { t0: t, t1: t + ticks, spot });
    });
    if (rest.length === 0) return;
    // Nobody tells where they went (a figure in the fog, a group that died on its way back): they gather
    // all the same and go out of sight on the road they came by.
    const from = roadOf(rest[0]?.keys[0]?.spot);
    if (from === null) {
      for (const u of rest) u.fell = done;
      return;
    }
    const h = this.helm(story, side, done, rest, count, count + 1, BEAT);
    h.keys.push(...via, {
      t0: t,
      t1: t + ticks,
      spot: { at: 'road', road: this.beyond(story.node, from) },
    });
    h.gone = t + ticks;
    h.lost = true;
  }

  /** The enemy figures that have just appeared on the roads of the place. */
  private newFigures(story: Story, now: Facts, before: Facts): FigureFact[] {
    return [...now.figures.values()].filter((f) => {
      if (before.figures.has(f.id)) return false;
      const edge = this.map.edges[f.edge];
      return story.node === null
        ? f.edge === story.edge
        : edge?.a === story.node || edge?.b === story.node;
    });
  }

  /** A point on the road a bit away from the place, towards where they came from. */
  private beyond(node: number | null, road: OnRoad): OnRoad {
    const towardB =
      node === null ? road.pos > EDGE_LENGTH / 2 : this.map.edges[road.edge]?.a === node;
    return { edge: road.edge, pos: towardB ? 350 : 650 };
  }

  // --- 5. While an ending is played -------------------------------------------------------------------

  private mover(id: string, owner: PlayerId): Mover {
    const known = this.movers.find((m) => m.id === id);
    if (known !== undefined) return known;
    const m: Mover = { id, owner, road: null, toB: true, gone: false };
    this.movers.push(m);
    return m;
  }

  /** Where the groups and figures the helmets stand for are now, between two snapshots too. */
  private follow(frame: RenderFrame): void {
    for (const m of this.movers) {
      const g = frame.groups.find((x) => x.group.id === m.id);
      if (g?.location.kind === 'edge') {
        const { edge, from_node, progress } = g.location;
        const fromA = this.map.edges[edge]?.a === from_node;
        m.road = { edge, pos: fromA ? progress : EDGE_LENGTH - progress };
        m.toB = fromA;
        m.gone = false;
        continue;
      }
      const f = frame.enemies.find((x) => x.figure.id === m.id);
      if (f !== undefined) {
        m.road = { edge: f.edge, pos: f.pos };
        m.toB = f.figure.toward_b;
      }
      m.gone = f === undefined;
    }
  }

  /**
   * Who comes up a road to a fight that goes on. A line-up holds back whoever heads for its place, from
   * the first frame both are seen; once the fight is over it only lets go of those it holds.
   */
  private hold(frame: RenderFrame): void {
    if (this.told.length === 0) return;
    const pieces = this.walking(frame);
    const byId = new Map(pieces.map((p) => [p.id, p]));
    const fighting = new Set(this.told.flatMap((s) => (s.end === null ? [...s.taken] : [])));
    const standing = new Set(
      this.told.flatMap((s) =>
        s.helms.flatMap((h) => (h.mover === null || h.gone <= this.clock ? [] : [h.mover.id])),
      ),
    );
    for (const story of this.told) {
      for (const w of story.waiting.values()) {
        if (w.how !== null) continue;
        const p = byId.get(w.id);
        if (p?.edge === w.edge && p.toB === w.toB) {
          w.pos = p.pos;
          w.piece = p.piece;
          continue;
        }
        w.gone = this.clock;
        w.how = this.gotThere(story, w, frame) ? 'arrived' : 'lost';
      }
      if (story.end !== null) continue;
      const fresh = pieces.flatMap((p) => {
        if (story.waiting.has(p.id) || fighting.has(p.id) || standing.has(p.id)) return [];
        const left = this.leftOf(story, p.edge, p.toB, p.pos);
        return left === null || left < 0 ? [] : [{ p, left }];
      });
      fresh.sort((a, b) => a.left - b.left);
      const opening = this.clock - story.start < 1;
      const since = story.under ? -Infinity : opening ? story.start : this.clock;
      for (const { p } of fresh)
        story.waiting.set(p.id, { ...p, since, gone: Infinity, how: null });
    }
  }

  /** Every piece on a road with the way it goes: a group that turns back goes to where it came from. */
  private walking(frame: RenderFrame): Omit<Waiting, 'since' | 'gone' | 'how'>[] {
    const next = new Map(frame.next?.view.groups.map((g) => [g.id, g.location]));
    const groups = frame.groups.flatMap((piece: RenderGroup) => {
      const { group, location } = piece;
      if (location.kind !== 'edge' || group.location.kind !== 'edge') return [];
      const fromA = this.map.edges[location.edge]?.a === location.from_node;
      const now = group.location.progress;
      const then = next.get(group.id);
      const back =
        then?.kind === 'edge'
          ? then.from_node === location.from_node && then.progress < now
          : then?.node === location.from_node;
      // Without a later snapshot of it, it goes on as it went.
      const known = then === undefined ? this.wayOf(group.id) : null;
      return [
        {
          id: group.id,
          side: piece.owner ?? this.me,
          edge: location.edge,
          toB: known ?? fromA !== back,
          fromA,
          pos: fromA ? location.progress : EDGE_LENGTH - location.progress,
          units: group.units,
          plate: null,
          figure: false,
          piece,
        },
      ];
    });
    const figures = frame.enemies.map((piece: RenderEnemy) => ({
      id: piece.figure.id,
      side: foeOf(this.me),
      edge: piece.edge,
      toB: piece.figure.toward_b,
      fromA: piece.figure.toward_b,
      pos: piece.pos,
      units: piece.figure.units,
      plate: plateText(piece.figure),
      figure: true,
      piece,
    }));
    return [...groups, ...figures];
  }

  private wayOf(id: string): boolean | null {
    for (const { waiting } of this.told) {
      const walker = waiting.get(id);
      if (walker !== undefined) return walker.toB;
    }
    return null;
  }

  /** Somebody who is not on the road any more came to its end: it did not turn back, die or go out of sight. */
  private gotThere(story: Story, w: Waiting, frame: RenderFrame): boolean {
    if (story.node === null) return false;
    if (w.figure) return (this.leftOf(story, w.edge, w.toB, w.pos) ?? Infinity) <= LEAVING;
    const at = frame.groups.find((g) => g.group.id === w.id)?.location;
    if (at !== undefined) return at.kind === 'node' && at.node === story.node;
    // It is one with the group that stands there (DEC-20).
    return (this.leftOf(story, w.edge, w.toB, w.pos) ?? Infinity) <= LEAVING;
  }

  /** The winner of a city does something new before its ending is over: the city is taken at once. */
  private interrupt(now: Facts, before: Facts): void {
    const t = now.tick + this.shift;
    for (const story of this.told) {
      const desk = this.desks.get(story);
      if (desk === undefined || story.ending !== 'captured' || story.end === null) continue;
      if (t <= story.end || t >= story.calm) continue;
      const h = story.helms.find((x) => x.mover === null && !x.lost);
      const id = h === undefined ? null : this.departure(story, desk, h.side, now, before);
      if (h === undefined || id === null) continue;
      story.flip = Math.min(story.flip ?? t, t);
      story.calm = t;
      story.free = Math.min(story.free, t);
      h.mover = this.mover(id, h.side);
      const from = Math.max(t, h.t1);
      const kept = h.keys.filter((k) => k.t0 < t);
      h.keys.splice(0, h.keys.length, ...kept, {
        t0: from,
        t1: from + BEAT.hasty,
        spot: { at: 'mover', mover: h.mover },
      });
      // Only a part of them may go on: the rest stands in the city.
      const g = now.groups.get(id) ?? now.figures.get(id);
      if (g?.units != null) h.counts.push({ t, units: g.units, charged: g.charged ?? 0 });
      h.gone = Infinity;
    }
  }

  /** The group of the winner that has just left the city, or `null`. */
  private departure(
    story: Story,
    desk: Desk,
    side: PlayerId,
    now: Facts,
    before: Facts,
  ): string | null {
    if (desk.fight.ids[side] !== null) {
      for (const id of story.taken) {
        const g = now.groups.get(id);
        if (g?.owner === side && g.road !== null) return id;
      }
      return null;
    }
    const left = this.newFigures(story, now, before).find((f) => {
      const edge = this.map.edges[f.edge];
      return edge?.a === story.node ? f.pos < LEAVING : f.pos > EDGE_LENGTH - LEAVING;
    });
    return left?.id ?? null;
  }

  /** A helmet that stands for a group gives way to it once the group has come as far as the helmet is. */
  private settleHelms(): void {
    for (const story of this.told) {
      for (const h of story.helms) {
        if (h.mover === null || h.gone !== Infinity) continue;
        const { mover } = h;
        if (this.clock < (h.keys.at(-1)?.t1 ?? 0)) continue;
        if (mover.gone) {
          h.lost = mover.road !== null && mover.owner !== this.me;
          h.gone = this.clock + (h.lost ? BEAT.fade : 0);
        } else if (this.isAway(story.node, mover.road)) h.gone = this.clock;
      }
      if (story.end === null) continue;
      const held = [...story.waiting.values()].some((w) => w.how === null || w.how === 'arrived');
      story.over = Math.max(
        story.calm,
        ...story.helms.map((h) => h.gone),
        held ? story.free + BEAT.walk : 0,
      );
    }
  }

  private isAway(node: number | null, road: OnRoad | null): boolean {
    if (node === null || road === null) return true;
    const e = this.map.edges[road.edge];
    const [a, b] = [this.map.nodes[e?.a ?? -1], this.map.nodes[e?.b ?? -1]];
    if (e === undefined || a === undefined || b === undefined) return true;
    if (e.a !== node && e.b !== node) return true;
    const share = (e.a === node ? road.pos : EDGE_LENGTH - road.pos) / EDGE_LENGTH;
    return share * Math.hypot(a.x - b.x, a.y - b.y) >= AWAY;
  }

  private prune(): void {
    const over = this.told.filter((s) => s.over <= this.clock);
    if (over.length + this.past.length > 0)
      this.past = [...this.past, ...over].filter((s) => !fallenGone(s, this.clock));
    if (over.length === 0) return;
    this.told = this.told.filter((s) => s.over > this.clock);
    for (const s of over) this.desks.delete(s);
    const used = new Set(this.told.flatMap((s) => s.helms.map((h) => h.mover)));
    this.movers = this.movers.filter((m) => used.has(m));
  }
}

interface Team {
  readonly team: string;
  readonly units: number;
  readonly spot: Spot;
}

/** When the first of the fights of a frame began. */
const earliest = (frame: RenderFrame): number =>
  Math.min(...frame.base.view.fights.map((f) => f.start_tick), frame.base.tick);

const roadTeam = (edge: number): string => `road ${String(edge)}`;

/** Did the capture take a charge (DEC-38)? The view after it says so. */
function paid(
  now: Facts,
  taker: PlayerId,
  node: number,
  before: number,
  groups: ReadonlySet<string>,
  own: boolean,
): boolean {
  const known = [...groups].flatMap((id) => {
    const g = now.groups.get(id);
    return g?.owner === taker ? [g.charged] : [];
  });
  if (own || known.length > 0) return known.reduce((n, c) => n + c, 0) < before;
  const seen = now.snapshot.view.nodes[node]?.seen;
  return seen?.enemy_charged == null || seen.enemy_charged < before;
}
