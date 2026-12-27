/**
 * What the queue of every own city does, tick by tick, from what player 0 is sent (`recruit_queue`,
 * `recruit_progress`, `recruit_waiting`, the fights and the events `recruited`, `rally_walk_paid`,
 * `rally_walk_no_cp`, `recruit_queue_lost`) and nothing else. A frame is a function of the render tick,
 * so pause, step and scrub need nothing special.
 */
import type { SnapshotMsg } from '@client/protocol.gen.ts';
import type { Film } from '../fight-line-up/engine.ts';
import type { Story } from '../fight-line-up/story.ts';

/** Ticks (10 a second). */
export const BEAT = {
  /** The made helmet moves into the city. */
  enter: 6,
  /** A made helmet walks to the road of its rally point, where the client's own piece takes over. */
  walk: 11,
  /** The next helmet of the stack comes forward. */
  slide: 3.5,
  /** The stack shrinks to the ring, and comes back. */
  shrink: 3.5,
  /** One more in the queue, one less. */
  join: 2.5,
  leave: 3,
  /** The queue is lost with its city. */
  lost: 6,
} as const;

export interface Made {
  readonly t: number;
  readonly node: number;
  readonly group: string;
  /** It walks to the rally point; `unpaid`: it should, but the CP do not pay it, so it stays. */
  readonly walks: boolean;
  readonly unpaid: boolean;
  /** How long it is on its way into the city, cut short when a fight comes first. */
  readonly span: number;
}

export interface Queue {
  readonly n: number;
  readonly progress: number;
  readonly waiting: boolean;
  readonly fight: boolean;
}

export interface Fight {
  readonly from: number;
  /** The road the attack comes by: the shrunk stack makes room on that side. */
  readonly road: number | null;
  /** The fight is over in the simulation: the outline goes on. */
  readonly end: number;
  /** The stack comes back: at once when the city holds, as its units are made again from this tick. */
  readonly calm: number;
  /** The city was lost at this tick of the picture. */
  readonly lost: number | null;
}

/** What the stack of a city shows at a tick. */
export interface StackNow {
  /** The helmets in the queue. */
  readonly n: number;
  /** The share of the front one that is made. */
  readonly p: number;
  /** It is made and has no room. */
  readonly waits: boolean;
  /** Nothing is made: a fight in the city. */
  readonly halt: boolean;
  /** How far the stack has shrunk to the ring, 0..1. */
  readonly small: number;
  /** The stack comes forward by a place: the share still to go. */
  readonly slide: number;
  /** The last one is joining (0..1), or has just been cancelled (1..0 fading, beyond `n`). */
  readonly join: number;
  readonly gone: number;
  /** The queue is lost with its city: 0..1. */
  readonly lost: number;
}

const clamp = (x: number): number => Math.min(1, Math.max(0, x));

export class Timeline {
  readonly made: Made[] = [];
  readonly fights = new Map<number, Fight[]>();
  private readonly queues: ReadonlyMap<number, readonly Queue[]>;
  readonly unit: number;

  constructor(film: Film, stories: readonly Story[]) {
    this.unit = film.rules.recruitTicks ?? 30;
    const queues = new Map<number, Queue[]>();
    film.snaps.forEach((s, i) => {
      const fighting = new Set(s.view.fights.map((f) => f.node));
      for (const n of s.view.nodes) {
        let list = queues.get(n.id);
        if (list === undefined) queues.set(n.id, (list = []));
        const own = n.owner === 0;
        list[i] = {
          n: own ? (n.recruit_queue ?? 0) : 0,
          progress: own ? (n.recruit_progress ?? 0) : 0,
          waiting: own && n.recruit_waiting === true,
          fight: fighting.has(n.id),
        };
      }
    });
    this.queues = queues;
    for (const s of stories) {
      if (s.node === null) continue;
      const lost = film.events.some((e) => e.kind === 'recruit_queue_lost' && e.data['node'] === s.node);
      const end = s.endTick ?? Infinity;
      const gone = lost && s.flip !== null ? s.flip : null;
      const list = this.fights.get(s.node) ?? [];
      list.push({ from: s.start, road: s.road, end, calm: gone === null ? end : Math.min(s.calm, end + 14), lost: gone });
      this.fights.set(s.node, list);
    }
    for (const e of film.events) {
      if (e.kind !== 'recruited' || e.data['player'] !== 0) continue;
      const t = e.tick - film.start;
      const node = e.data['node'] as number;
      const group = e.data['group'] as string;
      const about = (kind: string): boolean => film.events.some((x) => x.kind === kind && x.data['group'] === group && x.tick <= e.tick + 2);
      const next = this.fights.get(node)?.find((f) => f.from > t)?.from ?? Infinity;
      const walks = about('rally_walk_paid');
      this.made.push({ t, node, group, walks, unpaid: about('rally_walk_no_cp'), span: Math.min(walks ? BEAT.walk : BEAT.enter, next - t) });
    }
  }

  private at(node: number, i: number): Queue {
    const list = this.queues.get(node);
    return list?.[Math.min(list.length - 1, Math.max(0, i))] ?? { n: 0, progress: 0, waiting: false, fight: false };
  }

  fightOf(node: number, t: number): Fight | undefined {
    return this.fights.get(node)?.find((f) => t >= f.from && t < Math.max(f.calm, (f.lost ?? 0) + BEAT.lost) + BEAT.shrink);
  }

  /** A made unit still on its way at `t`. */
  moving(node: number, t: number): Made | undefined {
    return this.made.find((m) => m.node === node && t >= m.t && t < m.t + m.span);
  }

  /** The made unit that arrived last, for the light on the ring. */
  arrived(node: number, t: number, within: number): Made | undefined {
    return this.made.find((m) => m.node === node && !m.walks && t >= m.t + m.span && t < m.t + m.span + within);
  }

  /** The tick the made unit of `node` began to wait for room. */
  waitsFrom(node: number, t: number): number {
    let i = Math.floor(t + 1e-6);
    while (i > 0 && this.at(node, i - 1).waiting) i--;
    return i;
  }

  now(node: number, t: number, ease: { step(p: number): number }): StackNow | null {
    const i = Math.floor(t + 1e-6);
    const f = this.fightOf(node, t);
    if (f?.lost !== null && f !== undefined && t >= f.end) {
      // The simulation has taken the queue; on the picture the city falls a little later.
      const q = this.at(node, f.end - 1);
      const lost = clamp((t - (f.lost ?? 0)) / BEAT.lost);
      if (q.n === 0 || lost >= 1) return null;
      return { n: q.n, p: q.progress / this.unit, waits: false, halt: true, small: 1, slide: 0, join: 1, gone: 0, lost };
    }
    const q = this.at(node, i);
    const halt = q.fight;
    // The outline runs between the ticks, but never past what the server has counted plus one tick.
    const next = this.at(node, i + 1);
    const runs = !halt && !q.waiting && q.n > 0 && !(next.fight && next.progress === q.progress);
    const p = q.waiting ? 1 : clamp((q.progress + (runs ? t - i : 0)) / this.unit);
    const small = f === undefined ? 0 : t < f.calm ? clamp((t - f.from) / BEAT.shrink) : 1 - clamp((t - f.calm) / BEAT.shrink);
    const made = this.made.filter((m) => m.node === node && m.t <= t).at(-1);
    const slide = made === undefined ? 0 : 1 - clamp((t - made.t) / BEAT.slide);
    let join = 1;
    let gone = 0;
    for (let k = 0; k < Math.max(BEAT.join, BEAT.leave); k++) {
      const [a, b] = [this.at(node, i - k - 1), this.at(node, i - k)];
      const births = this.made.filter((m) => m.node === node && m.t === i - k).length;
      const d = b.n - a.n + births;
      if (i - k < 1 || d === 0) continue;
      if (d > 0) join = clamp((t - (i - k)) / BEAT.join);
      else gone = 1 - clamp((t - (i - k)) / BEAT.leave);
      break;
    }
    if (q.n === 0 && gone <= 0) return null;
    return { n: q.n, p: ease.step(p), waits: q.waiting && !halt, halt, small, slide, join, gone, lost: 0 };
  }
}

type View = SnapshotMsg['view'];

/** The view without the unit that is still on its way into the city `m.node` (or to its road). */
function without(view: View, m: Made): View {
  const alone = view.groups.find((g) => g.id === m.group && g.units === 1);
  if (alone !== undefined) return { ...view, groups: view.groups.filter((g) => g !== alone) };
  if (m.walks) return view;
  const home = view.groups.filter((g) => g.location.kind === 'node' && g.location.node === m.node).sort((a, b) => b.units - a.units)[0];
  if (home === undefined) return view;
  const units = home.units - 1;
  return {
    ...view,
    groups: view.groups.flatMap((g) => (g !== home ? [g] : units === 0 ? [] : [{ ...g, units, charged: Math.min(g.charged, units) }])),
  };
}

/**
 * The film as the scene gets it in the variants: the client's own recruit marks are gated off (the
 * stack stands for them), and a made unit counts in the city when its helmet has arrived there (at once with less motion, `reduced`).
 */
export function gate(film: Film, timeline: Timeline, reduced = false): Film {
  const drawn = film.drawn.map((s, i) => {
    let view: View = { ...s.view, nodes: s.view.nodes.map((n) => ({ ...n, recruit_queue: n.recruit_queue === null ? null : 0, recruit_progress: null, recruit_waiting: null })) };
    for (const m of timeline.made) if (!reduced && i >= m.t && i < m.t + m.span) view = without(view, m);
    return { ...s, view };
  });
  return { ...film, drawn, staged: null };
}
