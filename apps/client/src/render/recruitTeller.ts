/**
 * What the recruit stacks of the map show at a render tick (#1084, ui-style 87), told from the snapshots, the
 * events `recruited`, `rally_walk_paid`, `rally_walk_no_cp` and the stories of the fights, and nothing
 * else: pause, step, speed, a scrubbed replay and a reconnect need nothing of their own. Only cities whose
 * queue the view carries have a stack (AGENTS.md 4.4: a live view has the own ones only).
 *
 * A made unit counts in its city when its helmet has arrived there: `hold` gives the rest of the map the
 * frame without it until then. The HUD does not wait. Pure: no PixiJS, no clock of its own.
 */
import type { RenderFrame } from '../net/interpolate.ts';
import type { EventMsg, GroupView, PlayerId, SnapshotMsg } from '../protocol.gen.ts';
import type { Story } from './lineStory.ts';
import { clamp01 } from './recruitLayout.ts';
import { RECRUIT } from './style.ts';

/** What the stack of a city shows now. */
export interface StackNow {
  readonly owner: PlayerId;
  /** The helmets in the queue. */
  readonly count: number;
  /** The share of the front one that is made. */
  readonly made: number;
  /** It is made and has no room: for so many ticks (`null`: not so). */
  readonly waits: number | null;
  /** Nothing is made: a fight in the city. */
  readonly halt: boolean;
  /** How far the stack has shrunk to the row of a fight, 0..1. */
  readonly small: number;
  /** The road the attack comes by. */
  readonly road: number | null;
  /** The stack comes forward by a place: the share still to go. */
  readonly slide: number;
  /** How far the last one has joined, 0..1. */
  readonly join: number;
  /** One was just taken off: how much of it is left, behind the last one. */
  readonly gone: number;
  /** The queue goes with its city, 0..1. */
  readonly lost: number;
}

/** A made unit on its way, from its tick for `span` ticks. */
export interface Made {
  readonly tick: number;
  readonly node: number;
  readonly player: PlayerId;
  readonly group: string;
  /** It goes round the city to the road of its rally point, not in. */
  readonly walks: boolean;
  readonly span: number;
}

interface Birth {
  readonly tick: number;
  readonly node: number;
  readonly player: PlayerId;
  readonly group: string;
}

interface Queue {
  readonly owner: PlayerId | null;
  readonly count: number;
  readonly progress: number;
}

/** What is remembered of a queue between two snapshots; the ticks of its last changes. */
interface Memory {
  queue: Queue;
  /** The last snapshot that told the queue; a replay file does not tell an empty one from a hidden one. */
  told: number;
  joined: number;
  /** One was taken off, and how far the front one was. */
  left: number;
  leftAt: number;
  waits: number | null;
  /** The city changed hands without a fight on the picture. */
  lost: { readonly queue: Queue; readonly tick: number } | null;
}

const NEVER = Number.NEGATIVE_INFINITY;
/** The oldest birth that can still matter, ticks. */
const RECENT = 40;
/** The step between two snapshots of a replay, seconds; those of a match are closer. */
const SPARSE_S = 0.5;

export class RecruitTeller {
  private base: SnapshotMsg | null = null;
  private readonly memory = new Map<number, Memory>();
  private births: Birth[] = [];
  private readonly paid = new Set<string>();
  private readonly unpaid = new Set<string>();
  private events: readonly EventMsg[] | null = null;
  private read = 0;
  private held: { key: string; from: SnapshotMsg; base: SnapshotMsg } | null = null;
  private stacks_ = new Map<number, StackNow>();
  private made_: Made[] = [];

  /** The stacks to draw, by city. */
  get stacks(): ReadonlyMap<number, StackNow> {
    return this.stacks_;
  }

  /** The made units on their way. */
  get made(): readonly Made[] {
    return this.made_;
  }

  /** The cities where a unit is being made now: their barracks is at work. */
  get working(): ReadonlySet<number> {
    const out = new Set<number>();
    for (const [id, s] of this.stacks_)
      if (s.count > 0 && !s.halt && s.waits === null && s.lost === 0) out.add(id);
    return out;
  }

  /**
   * `unit`: ticks a unit takes (`null`: not known, nothing is shown); `clock`: the clock of `stories`;
   * `still`: less motion, nothing slides or flies.
   */
  update(
    frame: RenderFrame,
    events: readonly EventMsg[],
    stories: readonly Story[],
    clock: number,
    unit: number | null,
    tickHz: number,
    still: boolean,
  ): void {
    this.readEvents(events);
    if (frame.base !== this.base) this.readBase(frame.base, tickHz);
    this.stacks_ = new Map();
    this.made_ = [];
    if (unit === null || unit <= 0) return;
    const fights = new Map<number, Story>();
    for (const s of stories) {
      if (s.node === null || clock < s.start) continue;
      const known = fights.get(s.node);
      if (known === undefined || s.start > known.start) fights.set(s.node, s);
    }
    for (const [id, memory] of this.memory) {
      const story = fights.get(id) ?? null;
      const now = this.stackOf(id, memory, story, frame, clock, unit, still);
      if (now !== null) this.stacks_.set(id, now);
    }
    if (!still) this.made_ = this.flying(frame, stories, clock);
  }

  /**
   * The frame without the units still on their way; the same object as the one given while there is none,
   * and the same snapshot in it while the same ones are.
   */
  hold(frame: RenderFrame): RenderFrame {
    // Between two snapshots of a replay the numbers do not know the unit yet.
    const on = this.made_.filter((m) => m.tick <= frame.base.tick);
    const changes = new Map<string, GroupView | null>();
    for (const m of on) without(frame.base.view.groups, m, changes);
    if (changes.size === 0) {
      this.held = null;
      return frame;
    }
    const apply = (group: GroupView): GroupView | null => {
      const change = changes.get(group.id);
      return change === undefined ? group : change;
    };
    const key = on.map((m) => m.group).join();
    if (this.held === null || this.held.from !== frame.base || this.held.key !== key) {
      const groups = frame.base.view.groups.flatMap((g) => apply(g) ?? []);
      const base = { ...frame.base, view: { ...frame.base.view, groups } };
      this.held = { key, from: frame.base, base };
    }
    return {
      ...frame,
      base: this.held.base,
      groups: frame.groups.flatMap((g) => {
        const group = apply(g.group);
        return group === null ? [] : [{ ...g, group }];
      }),
    };
  }

  private readEvents(events: readonly EventMsg[]): void {
    const same = events === this.events;
    if (same && events.length === this.read) return;
    const from = same && events.length > this.read ? this.read : 0;
    if (from === 0) {
      this.births = [];
      this.paid.clear();
      this.unpaid.clear();
    }
    for (let i = from; i < events.length; i++) {
      const event = events[i];
      if (event === undefined) continue;
      const { node, player, group } = event.data;
      if (typeof group !== 'string') continue;
      if (event.kind === 'rally_walk_paid') this.paid.add(group);
      else if (event.kind === 'rally_walk_no_cp') this.unpaid.add(group);
      else if (
        event.kind === 'recruited' &&
        typeof node === 'number' &&
        (player === 0 || player === 1)
      )
        this.births.push({ tick: event.tick, node, player, group });
    }
    this.events = events;
    this.read = events.length;
  }

  /** The births after the tick `from` up to `to`, the newest first; the events come in tick order. */
  private born(from: number, to: number): Birth[] {
    const out: Birth[] = [];
    for (let i = this.births.length - 1; i >= 0; i--) {
      const b = this.births[i];
      if (b === undefined || b.tick <= from) break;
      if (b.tick <= to) out.push(b);
    }
    return out;
  }

  private readBase(base: SnapshotMsg, tickHz: number): void {
    const before = this.base?.tick ?? null;
    const step = before === null ? NEVER : base.tick - before;
    // Further on than the next snapshot of a replay: what stands there now is not seen to come.
    const jumped = step < 0 || step > SPARSE_S * tickHz;
    // What changed between two snapshots did so about halfway: a replay paused on the later one shows it.
    const changed = before === null || jumped ? base.tick : before + Math.ceil(step / 2);
    this.base = base;
    if (jumped) this.memory.clear();
    const born = jumped ? [] : this.born(before ?? 0, base.tick);
    for (const node of base.view.nodes) {
      const old = this.memory.get(node.id);
      const count = node.owner === null ? 0 : Math.max(0, node.recruit_queue ?? 0);
      const queue: Queue = { owner: node.owner, count, progress: node.recruit_progress ?? 0 };
      const waits = count > 0 && node.recruit_waiting === true;
      if (old === undefined) {
        // Met as it is: whatever stands there has stood there for long.
        if (jumped || count > 0)
          this.memory.set(node.id, {
            queue,
            told: node.recruit_queue === null ? NEVER : base.tick,
            joined: jumped ? NEVER : changed,
            left: NEVER,
            leftAt: 0,
            waits: waits ? (jumped ? NEVER : base.tick) : null,
            lost: null,
          });
        continue;
      }
      if (old.queue.owner !== node.owner) {
        old.lost = old.queue.count > 0 ? { queue: old.queue, tick: base.tick } : null;
        old.joined = count > 0 ? changed : NEVER;
        old.left = NEVER;
        old.told = NEVER;
      } else {
        const change = count - old.queue.count + born.filter((b) => b.node === node.id).length;
        if (change > 0) old.joined = changed;
        else if (change < 0) {
          old.left = changed;
          old.leftAt = old.queue.progress;
        }
      }
      old.waits = waits ? (old.waits ?? base.tick) : null;
      old.queue = queue;
      if (node.recruit_queue !== null) old.told = base.tick;
    }
  }

  private stackOf(
    id: number,
    memory: Memory,
    story: Story | null,
    frame: RenderFrame,
    clock: number,
    unit: number,
    still: boolean,
  ): StackNow | null {
    const t = frame.tick;
    const over = (ticks: number, since: number): number =>
      still ? 1 : clamp01((t - since) / ticks);
    const shrink = story === null ? 1 : clamp01((clock - story.start) / RECRUIT.shrink);
    // A city that fell keeps its stack until its winner has walked in: so long it is shown as it was.
    if (story !== null && story.end !== null && story.flip !== null && clock >= story.end) {
      const was = story.was?.nodes[id];
      const count = was?.recruit_queue ?? 0;
      const gone = clock - story.flip;
      const lost = still ? (gone >= 0 ? 1 : 0) : clamp01(gone / RECRUIT.lost.ticks);
      if (was !== undefined && was.owner !== null && count > 0) {
        if (lost >= 1) return null;
        return {
          ...REST,
          owner: was.owner,
          count,
          made: clamp01((was.recruit_progress ?? 0) / unit),
          halt: true,
          small: still || story.under ? 1 : shrink,
          road: story.road,
          lost,
        };
      }
    }
    if (memory.lost !== null && story === null) {
      const { queue, tick } = memory.lost;
      const lost = over(RECRUIT.lost.ticks, tick);
      if (lost < 1 && queue.owner !== null)
        return {
          ...REST,
          owner: queue.owner,
          count: queue.count,
          made: clamp01(queue.progress / unit),
          halt: true,
          lost,
        };
    }
    const { queue } = memory;
    if (queue.owner === null) return null;
    const born = this.born(frame.base.tick, t).filter((b) => b.node === id);
    const count = Math.max(0, queue.count - born.length);
    const gone = count === queue.count ? 1 - over(RECRUIT.leave.ticks, memory.left) : 0;
    if (count === 0 && gone <= 0) return null;
    const fighting = frame.base.view.fights.some((f) => f.node === id);
    const begun = story !== null && !story.under ? story.start - (frame.over ?? 0) : NEVER;
    const halt = story === null ? fighting : story.end === null || clock < story.end;
    // The work runs on between two snapshots, but not while the city fights.
    const from = born[0]?.tick ?? frame.base.tick;
    const since = fighting ? (story?.end == null ? t : Math.max(from, story.endTick)) : from;
    const until = !fighting && halt ? Math.max(from, begun) : t;
    const progress = born.length > 0 ? 0 : count === 0 ? memory.leftAt : queue.progress;
    const waits = !halt && born.length === 0 ? memory.waits : null;
    const runs = count > 0 && memory.waits === null ? Math.max(0, until - since) : 0;
    const last = this.born(t - RECENT, t).find((b) => b.node === id);
    let small = halt ? 1 : 0;
    if (story !== null && !still) {
      if (halt) small = story.under ? 1 : shrink;
      else small = 1 - clamp01((clock - (story.end ?? clock)) / RECRUIT.shrink);
    }
    return {
      owner: queue.owner,
      count,
      made: waits !== null ? 1 : clamp01((progress + runs) / unit),
      waits: waits === null ? null : t - waits,
      halt,
      small,
      road: story?.road ?? null,
      slide: last === undefined ? 0 : 1 - over(RECRUIT.slide, last.tick),
      join: over(RECRUIT.join.ticks, memory.joined),
      gone,
      lost: 0,
    };
  }

  private flying(frame: RenderFrame, stories: readonly Story[], clock: number): Made[] {
    const shift = clock - frame.tick;
    const out: Made[] = [];
    for (const b of this.born(frame.tick - RECRUIT.walk.ticks, frame.tick)) {
      const node = frame.base.view.nodes[b.node];
      if (node === undefined || node.owner !== b.player) continue;
      if ((this.memory.get(b.node)?.told ?? NEVER) < b.tick - RECENT) continue;
      const group = frame.base.view.groups.find((g) => g.id === b.group);
      const walks =
        !this.unpaid.has(b.group) &&
        (this.paid.has(b.group) || (node.rally_point !== null && group?.order != null));
      let span: number = walks ? RECRUIT.walk.ticks : RECRUIT.enter.ticks;
      for (const s of stories)
        if (s.node === b.node && s.start - shift >= b.tick)
          span = Math.min(span, s.start - shift - b.tick);
      if (frame.tick < b.tick + span) out.push({ ...b, walks, span });
    }
    return out;
  }
}

const REST = { waits: null, small: 0, road: null, slide: 0, join: 1, gone: 0 } as const;

/** Takes the unit `m` out of the groups of its city: into `changes`, by the id of the group. */
function without(
  groups: readonly GroupView[],
  m: Made,
  changes: Map<string, GroupView | null>,
): void {
  const alone = groups.find((g) => g.id === m.group && g.units === 1);
  if (alone !== undefined) {
    changes.set(alone.id, null);
    return;
  }
  if (m.walks) return;
  let home: GroupView | null = null;
  for (const g of groups)
    if (g.location.kind === 'node' && g.location.node === m.node && g.units > (home?.units ?? 0))
      home = g;
  if (home === null) return;
  const units = home.units - 1;
  changes.set(
    home.id,
    units === 0 ? null : { ...home, units, charged: Math.min(home.charged, units) },
  );
}
