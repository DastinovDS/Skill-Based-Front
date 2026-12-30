/**
 * Which cities share a sign at the screen edge, and where each sign stands (ui-style 94, "The rule of the
 * pile"). No drawing, no DOM: css px of the screen in, places out.
 *
 * A city out of view has its sign where the way from the middle of the screen to it leaves the screen, aside
 * only from the interface and the sign of the capital. The cities take their places one after another, those
 * that have a sign already first: so what is new never moves what stands. A city joins a sign only if its own
 * would lie on it or nearly so.
 */
import { THREAT_RANK, type CityThreat } from '../match/cityThreats.ts';
import type { Point } from '../render/camera.ts';

export type Side = 'left' | 'right' | 'top' | 'bottom';

/** A box on the screen, css px. */
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/**
 * How far a tab reaches: from its middle to the edge of the screen, along the edge to each side, into the
 * screen; how much deeper each one behind it.
 */
export const REACH = { edge: 21, along: 25, deep: 19, lip: 16 } as const;

/** The air between two signs, to the interface, to the ends of a side. */
export const AIR = 6;
/** Two signs nearer than this are one: the width of a tab and the air. They part again only past `PART`. */
export const JOIN = 2 * REACH.along + AIR;
export const PART = JOIN + 16;
/** So many signs a side has before it counts as crowded. */
export const FEW = 3;
/** On a crowded side a new sign joins the nearest one within three tabs; it parts again past `CROWD_PART`. */
export const CROWD = 3 * JOIN;
export const CROWD_PART = CROWD + 16;
/** How far a sign steps aside for a city or a name in view. */
export const ASIDE = JOIN;
/** How many of a pile are to be seen: the top one and the edges of two. */
export const SEEN = 3;
/** What the ones behind add to the depth of a tab. */
const WHOLE = (SEEN - 1) * REACH.lip;
/** A city is out of view with less than this of it on the screen, in view again with `BACK` more. */
export const IN_VIEW = 6;
export const BACK = 10;
/** So far past a corner a sign keeps its side; so much nearer a place on the other hand must be to be taken. */
const HOLD = 16;

export interface Ground {
  readonly threats: readonly CityThreat[];
  /** The part of the screen the map is seen in. */
  readonly view: Box;
  /** What a sign must not lie on: the interface, the sign of the capital. */
  readonly busy: readonly Box[];
  /** What it leaves readable if a step aside is enough: the cities in view and their names. */
  readonly soft: readonly Box[];
  /** Where a city is on the screen. */
  readonly place: (node: number) => Point;
  /** The camera is on its way: a sign goes with it and steps aside for cities and names only once it rests. */
  readonly moving: boolean;
}

export interface Pile {
  readonly side: Side;
  /** The city whose place on the edge the sign has: the one that has stood longest. */
  readonly anchor: number;
  /** Its cities, the most urgent first. */
  readonly all: readonly CityThreat[];
  /** The middle of the sign. */
  readonly x: number;
  readonly y: number;
  /** The way along the edge from its own place. */
  readonly aside: number;
}

/** What is known of a city out of view from the frame before. */
interface Memory {
  /** Its turn: who came first keeps the place. */
  readonly turn: number;
  /** The side its way leaves by; the side its sign stands on, another one if there is room only round the corner. */
  side: Side;
  on: Side;
  /** How far aside from the interface, and from cities and names on top of that. */
  hard: number;
  soft: number;
  /** The anchor of its pile. */
  pile: number;
}

/** A sign while the places are given out. */
interface Sign {
  readonly anchor: number;
  readonly all: CityThreat[];
  readonly edge: Edge;
  /** Its place along the edge, aside from the interface only. */
  readonly v: number;
  /** How far from there for a city or a name. */
  soft: number;
}

/** From the middle of the screen to the edge. */
export const OUT: Readonly<Record<Side, Point>> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};
export const upright = (side: Side): boolean => side === 'left' || side === 'right';

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

/** Two tabs further apart than `JOIN` by this measure never touch, not in a corner either. */
export const apart = (a: Point, b: Point): number =>
  Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

/** Where a sign stands. */
const spot = (sign: Sign): Point => sign.edge.at(sign.v + sign.soft);

export class Piles {
  readonly #known = new Map<number, Memory>();
  #turns = 0;

  /** The city is out of view and has a part in a sign. */
  has(node: number): boolean {
    return this.#known.has(node);
  }

  lay(g: Ground): Pile[] {
    const off = this.#outOfView(g);
    const signs = this.#stand(g, off);
    return this.#stepAside(g, signs).map((sign) => ({
      side: sign.edge.side,
      anchor: sign.anchor,
      all: sign.all.sort(
        (a, b) => THREAT_RANK[a.kind] - THREAT_RANK[b.kind] || a.from - b.from || a.node - b.node,
      ),
      ...spot(sign),
      aside: this.#of(sign.anchor).hard + sign.soft,
    }));
  }

  /** The cities out of view, who stands longest first; new ones queue up behind, the longest in trouble first. */
  #outOfView({ threats, view, place }: Ground): CityThreat[] {
    const off = threats.filter((t) => {
      const at = place(t.node);
      const d = IN_VIEW + (this.#known.has(t.node) ? BACK : 0);
      return !(
        at.x > view.x0 + d &&
        at.x < view.x1 - d &&
        at.y > view.y0 + d &&
        at.y < view.y1 - d
      );
    });
    const now = new Set(off.map((t) => t.node));
    for (const node of [...this.#known.keys()]) if (!now.has(node)) this.#known.delete(node);
    const fresh = off.filter((t) => !this.#known.has(t.node));
    for (const { node } of fresh.sort((a, b) => a.since - b.since || a.node - b.node)) {
      const { side } = exitSide(view, place(node));
      this.#known.set(node, { turn: this.#turns++, side, on: side, hard: 0, soft: 0, pile: node });
    }
    return off.sort((a, b) => this.#of(a.node).turn - this.#of(b.node).turn);
  }

  /** Gives each city a sign of its own or a part in one that stands. */
  #stand(g: Ground, off: readonly CityThreat[]): Sign[] {
    const before = new Map([...this.#known].map(([node, m]) => [node, m.pile]));
    const signs: Sign[] = [];
    for (const threat of off) {
      const m = this.#of(threat.node);
      const { edge, v } = this.#own(g, m, g.place(threat.node));
      const own = edge.at(v);
      const full = signs.filter((s) => s.edge.side === edge.side).length >= FEW;
      const near = signs
        .map((sign) => ({
          sign,
          d: apart(spot(sign), own),
          held: before.get(threat.node) === before.get(sign.anchor),
        }))
        .filter(({ d, held }) => d < (full ? (held ? CROWD_PART : CROWD) : held ? PART : JOIN))
        .sort((a, b) => a.d - b.d)[0]?.sign;
      if (near === undefined) {
        m.pile = threat.node;
        signs.push({ anchor: threat.node, all: [threat], edge, v, soft: 0 });
        continue;
      }
      near.all.push(threat);
      // In a corner it counts as one of the side its sign is on, so it does not turn when it parts.
      const { side } = near.edge;
      Object.assign(m, { pile: near.anchor, side, on: side, hard: 0, soft: 0 });
    }
    return signs;
  }

  /**
   * A sign goes a little further aside if it would cover a city or a name, but not onto a sign that has its place
   * and not past it. With no room left beside that sign it joins it.
   */
  #stepAside(g: Ground, signs: readonly Sign[]): Sign[] {
    const out: Sign[] = [];
    for (const sign of signs) {
      const { anchor, all, edge, v } = sign;
      const m = this.#of(anchor);
      const walls = edge.stretches(g.busy, WHOLE);
      const names = edge.stretches(g.soft, 0);
      const room = (x: number): boolean =>
        edge.free(x, walls, AIR) &&
        out.every(
          (p) =>
            apart(spot(p), edge.at(x)) >= JOIN &&
            (p.edge.side !== edge.side || x > p.v + p.soft === v > p.v),
        );
      if (!g.moving) {
        m.soft = edge.step(v, m.soft, ASIDE, (x) => room(x) && edge.free(x, names, 0)) ?? 0;
      }
      if (!room(v + m.soft)) {
        const step = edge.step(v, m.soft, JOIN, room);
        const at = edge.at(v);
        const near = [...out].sort((a, b) => apart(spot(a), at) - apart(spot(b), at))[0];
        if (step === undefined && near !== undefined) {
          near.all.push(...all);
          for (const t of all) this.#of(t.node).pile = near.anchor;
          m.soft = 0;
          continue;
        }
        m.soft = step ?? 0;
      }
      sign.soft = m.soft;
      out.push(sign);
    }
    return out;
  }

  /**
   * The place a city's own sign has: where its way leaves the screen, aside from the interface only, round a corner
   * if that is nearer. The depth of a whole pile counts, so a tab that joins one moves nothing.
   */
  #own(g: Ground, m: Memory, at: Point): { edge: Edge; v: number } {
    const { side, u } = exitSide(g.view, at, m.side);
    m.side = side;
    const edge = new Edge(g.view, side);
    const base = edge.clamp(u);
    const walls = edge.stretches(g.busy, WHOLE);
    const stay = (on: Side): number => (m.on === on ? HOLD : 0);
    const here = edge.step(base, m.on === side ? m.hard : 0, Infinity, (v) =>
      edge.free(v, walls, AIR),
    );
    let best = {
      edge,
      v: base + (here ?? 0),
      way: here === undefined ? Infinity : Math.abs(here) - stay(side),
    };
    // The corners matter only to a sign that has to give way.
    if (here !== 0) {
      for (const end of [-1, 1] as const) {
        const next = new Edge(g.view, edge.beyond(end));
        const first = next.clamp(next.from(side));
        const others = next.stretches(g.busy, WHOLE);
        const more = next.step(first, 0, Infinity, (v) => next.free(v, others, AIR));
        if (more === undefined) continue;
        const way = edge.to(base, end) + JOIN + AIR + Math.abs(more) - stay(next.side);
        if (way < best.way) best = { edge: next, v: first + more, way };
      }
    }
    m.on = best.edge.side;
    m.hard = m.on === side ? best.v - base : best.way;
    return best;
  }

  #of(node: number): Memory {
    return this.#known.get(node) as Memory;
  }
}

/** Where the way from the middle of a box to `to` leaves it. */
function exitOf(r: Box, to: Point): Point {
  const m = { x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 };
  const d = { x: to.x - m.x, y: to.y - m.y };
  const [kx, ky] = [
    (r.x1 - r.x0) / 2 / Math.max(1e-9, Math.abs(d.x)),
    (r.y1 - r.y0) / 2 / Math.max(1e-9, Math.abs(d.y)),
  ];
  return kx <= ky
    ? { x: d.x < 0 ? r.x0 : r.x1, y: m.y + d.y * kx }
    : { x: m.x + d.x * ky, y: d.y < 0 ? r.y0 : r.y1 };
}

/**
 * The side by which the way to a place leaves the screen, and where on it. Just past a corner it is still the
 * side it was.
 */
export function exitSide(view: Box, at: Point, was?: Side): { side: Side; u: number } {
  const out = exitOf(view, at);
  const side: Side =
    out.x <= view.x0 + 0.01
      ? 'left'
      : out.x >= view.x1 - 0.01
        ? 'right'
        : out.y <= view.y0 + 0.01
          ? 'top'
          : 'bottom';
  if (was !== undefined && upright(was) !== upright(side)) {
    const o = OUT[was];
    const corner = {
      x: o.x < 0 ? view.x0 : o.x > 0 ? view.x1 : out.x,
      y: o.y < 0 ? view.y0 : o.y > 0 ? view.y1 : out.y,
    };
    if (Math.abs(corner.x - out.x) + Math.abs(corner.y - out.y) < HOLD) {
      return { side: was, u: upright(was) ? out.y : out.x };
    }
  }
  return { side, u: upright(side) ? out.y : out.x };
}

/** A part of an edge that is taken, along it. */
type Stretch = readonly [number, number];

/** One side of the screen: the places a tab can have on it. */
class Edge {
  readonly #lo: number;
  readonly #hi: number;
  readonly #wall: number;
  readonly #into: number;
  readonly #tall: boolean;

  constructor(
    view: Box,
    readonly side: Side,
  ) {
    this.#tall = upright(side);
    [this.#lo, this.#hi] = this.#tall ? [view.y0, view.y1] : [view.x0, view.x1];
    this.#wall = { left: view.x0, right: view.x1, top: view.y0, bottom: view.y1 }[side];
    this.#into = side === 'left' || side === 'top' ? 1 : -1;
  }

  clamp(u: number): number {
    return clamp(u, this.#lo + REACH.along + AIR, this.#hi - REACH.along - AIR);
  }

  at(v: number): Point {
    const c = this.#wall + this.#into * REACH.edge;
    return this.#tall ? { x: c, y: v } : { x: v, y: c };
  }

  /** The side round the corner at the low (-1) or the high end. */
  beyond(end: -1 | 1): Side {
    return this.#tall ? (end < 0 ? 'top' : 'bottom') : end < 0 ? 'left' : 'right';
  }

  /** The end of this side at the corner with another one. */
  from(other: Side): number {
    return other === 'left' || other === 'top' ? this.#lo : this.#hi;
  }

  /** The way from a place to an end. */
  to(v: number, end: -1 | 1): number {
    return (end < 0 ? v - this.#lo : this.#hi - v) - REACH.along - AIR;
  }

  /** The boxes a sign `more` px deeper than a tab would lie on. */
  stretches(boxes: readonly Box[], more: number): Stretch[] {
    const deep = this.#wall + this.#into * (REACH.edge + REACH.deep + more);
    const [near, far] = [Math.min(this.#wall, deep), Math.max(this.#wall, deep)];
    return boxes.flatMap((b): Stretch[] => {
      const [d0, d1, a, c] = this.#tall ? [b.x0, b.x1, b.y0, b.y1] : [b.y0, b.y1, b.x0, b.x1];
      return d1 > near && d0 < far ? [[a, c]] : [];
    });
  }

  free(v: number, list: readonly Stretch[], air: number): boolean {
    const half = REACH.along + air;
    return this.clamp(v) === v && list.every(([a, c]) => v + half <= a || v - half >= c);
  }

  /** The nearest way aside from `base` that is `ok`; on the hand it was on unless the other is nearer by a margin. */
  step(base: number, was: number, most: number, ok: (v: number) => boolean): number | undefined {
    if (ok(base)) return 0;
    const end = Math.min(most, this.#hi - this.#lo);
    const first = (way: number): number | undefined => {
      for (let d = 1; d <= end; d += 1) if (ok(base + way * d)) return way * d;
      return undefined;
    };
    const [up, down] = [first(1), first(-1)];
    if (up === undefined || down === undefined) return up ?? down;
    const lean = was > 0 ? -HOLD : was < 0 ? HOLD : 0;
    return up + lean <= -down ? up : down;
  }
}
