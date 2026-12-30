/**
 * Where everybody of a line-up is at a time (#1077): the ground of every story (`lineGround.ts`), the
 * ways between its places, the big helmets of the end and the groups they follow. CSS px round the city
 * or the meeting point of the story. Pure, no PixiJS.
 *
 * Nothing here depends on how the picture got to a moment (#1136): the ground is searched for a step of the
 * zoom, from what the arrival was told with (`Epoch.view`, `Epoch.beside`), and kept.
 */
import { easeEngrave, easeTravel } from '../theme/tokens.ts';
import { EDGE_LENGTH } from '../net/interpolate.ts';
import type { MapFile, PlayerId, View } from '../protocol.gen.ts';
import { symbolScale, type Point } from './camera.ts';
import { edgeEnds, fightPoint, roadPosition } from './layout.ts';
import { foeOf, type OnRoad } from './lineFacts.ts';
import {
  INNER,
  OUTER,
  findField,
  footprint,
  lineScale,
  rescale,
  standAt,
  type Block,
  type Field,
  type Stand,
} from './lineGround.ts';
import { WATER, type LandAt } from './lineLand.ts';
import {
  BEAT,
  at,
  isAt,
  roadOf,
  type Helm,
  type Hold,
  type Key,
  type Spot,
  type Story,
  type Unit,
  type Waiting,
} from './lineStory.ts';
import { AWAY } from './lineTeller.ts';
import {
  WAIT,
  along,
  besideFigure,
  besideRoad,
  clearOf,
  stopBefore,
  walkerBoxes,
  walkerFront,
  walkerHalf,
  wayRound,
  type Box,
  type Wall,
} from './lineWait.ts';
import { edgeRadius } from './placeLayout.ts';
import { UNIT_SIDES } from './style.ts';

/** Below this camera scale one helmet with its number stands for a side (CSS px per world unit). */
export const LINE_ZOOM = 0.75;
/** Half the way between the two helmets of a fight on a road from far out, world units. */
const ROAD_APART = 15;
/** From the edge of the city to the helmet of an attacker from far out, world units. */
const GATE_GAP = 6;
/** From helmet to helmet of one side, px at scale 1. */
const HELMS_APART = 36;
/** The steps of the zoom the ground is searched for: between them it only grows, so nothing hops. */
const STEP = 1.15;
/** Held back this far, world units, a pointer with no room is gone. */
const POINTER_GOES = 12;

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;

/** Where a piece stops for one ground: world units before the end of its way. */
interface Stop {
  readonly ground: Field;
  readonly left: number;
  /** On a road too short to stand on: this far beside it, to the right of its way. */
  readonly aside: number;
  /** Its pointer would lie on somebody: it goes while the piece waits. */
  readonly blind: boolean;
}

/** Where a piece is held back, world units, and how much of its pointer shows. */
export interface Held extends Point {
  readonly pointer: number;
}

/** The room of a piece and how far before the end of its road it stops, for one zoom. */
interface Stops {
  readonly zoom: number;
  readonly boxes: readonly Box[];
  /** The farthest it can wait, and from it to the next one behind it, world units. */
  readonly most: number;
  readonly length: number;
  /** By the arrival, with the ground it was found for. */
  readonly by: Map<number, Stop>;
}

export interface Pose extends Stand {
  /** -1 looks left, 1 looks right; in between it turns. */
  readonly face: number;
}

/** What the places are found on. */
export interface LineWorld {
  readonly map: MapFile;
  /** The viewer, whose helmets look right when nothing says otherwise. */
  readonly me: PlayerId;
  /** The radius of the body of a place, world units. */
  radiusOf(node: number): number;
  /**
   * Names, signs, other cities and the points of the threats of `view`, CSS px of the map at `zoom`. What
   * only the pointer or a selection shows is not among them: a line-up does not depend on it.
   */
  blocks(zoom: number, node: number | null, view: View, road: number | null): readonly Block[];
  /** The name and the signs of a place and the room of its figure, CSS px round its middle at `zoom`. */
  signs(
    zoom: number,
    node: number,
    view: View,
    road: number | null,
  ): { readonly figure: Box; readonly all: readonly Box[] };
  readonly land: LandAt;
  /** The figure of the room of a place at its foot, world units; `null`: none is shown. */
  figureBox(node: number): {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  } | null;
  /** How much of the number on a helmet in the middle of a place shows: its figure may say it. */
  numberShare(node: number): number;
}

const stepOf = (zoom: number): number => Math.round(Math.log(zoom) / Math.log(STEP));

export class LinePlaces {
  zoom = 1;
  /** Less motion: who is held back stands where it waits, without the ways between. */
  still = false;
  private stories: readonly Story[] = [];
  /** The ground of each arrival, by the step of the zoom it was searched for. */
  private readonly fields = new Map<Story, Map<number, Field[]>>();
  /** The step each story shows now. */
  private readonly steps = new Map<Story, number>();
  private readonly gathered = new Map<Helm, Pose>();
  private readonly axes = new Map<Story, { readonly zoom: number; readonly axis: number }>();
  /** Where somebody waits for each ground of the story that holds it. */
  private readonly stops = new WeakMap<Waiting, Stops>();
  private readonly ways = new WeakMap<Key, { readonly ends: string; readonly way: Point[] }>();

  constructor(private readonly world: LineWorld) {}

  /** One helmet a side: the camera is too far out for a line-up. */
  get far(): boolean {
    return this.zoom < LINE_ZOOM;
  }

  /** The camera and the stories of this frame; `lying`: over, only their fallen are still drawn. */
  begin(zoom: number, stories: readonly Story[], lying: readonly Story[] = []): void {
    if (zoom !== this.zoom) this.gathered.clear();
    this.zoom = zoom;
    this.stories = stories;
    const used = new Set([...stories, ...lying]);
    // A story that stands on keeps those beside it whose ground its own was chosen by.
    for (const s of used) for (const e of s.epochs) for (const o of e.beside) used.add(o.story);
    for (const kept of [this.fields, this.steps, this.axes])
      for (const s of kept.keys()) if (!used.has(s)) kept.delete(s);
    for (const h of this.gathered.keys())
      if (!stories.some((s) => s.helms.includes(h))) this.gathered.delete(h);
    // The next step of the zoom: one story a frame.
    const step = stepOf(zoom);
    const old = [...stories, ...lying].find((s) => (this.steps.get(s) ?? step) !== step);
    if (old === undefined) return;
    this.steps.set(old, step);
    this.gathered.clear();
  }

  // --- The ground -------------------------------------------------------------------------------------

  /** The place of a story, CSS px of the map. */
  origin(s: Story, zoom = this.zoom): Point {
    const p = fightPoint(this.world.map, s.node, s.edge, s.point) ?? { x: 0, y: 0 };
    return { x: p.x * zoom, y: p.y * zoom };
  }

  /** The radius of the edge of the city, CSS px; 0 on a road. */
  ringOf(s: Story, zoom = this.zoom): number {
    return s.node === null ? 0 : edgeRadius(this.world.radiusOf(s.node), zoom);
  }

  /**
   * The ground a story stands on since its arrival `epoch`. From far out nobody stands there, but its
   * fallen lie there after it.
   */
  field(s: Story, epoch = s.epochs.length - 1): Field {
    let step = this.steps.get(s);
    if (step === undefined) {
      step = stepOf(this.zoom);
      this.steps.set(s, step);
    }
    const f = this.ground(s, Math.max(0, epoch), step);
    return rescale(f, this.ringOf(s), lineScale(this.zoom));
  }

  /** The ground of an arrival as it was searched for a step of the zoom. */
  private ground(s: Story, epoch: number, step: number): Field {
    let steps = this.fields.get(s);
    if (steps === undefined) this.fields.set(s, (steps = new Map<number, Field[]>()));
    let fields = steps.get(step);
    if (fields === undefined) steps.set(step, (fields = []));
    for (let i = fields.length; i <= epoch; i++) fields.push(this.find(s, i, step, fields));
    return fields[epoch] as Field;
  }

  private find(s: Story, epoch: number, step: number, fields: readonly Field[]): Field {
    const zoom = STEP ** step;
    const e = s.epochs[epoch] ?? s.epochs[0];
    const inner = foeOf(s.outer);
    const places = [e?.places[inner] ?? [], e?.places[s.outer] ?? []] as const;
    const t = e?.t ?? s.start;
    const base: Field = {
      axis: this.heading(s),
      ring: this.ringOf(s, zoom),
      k: lineScale(zoom),
      push: 0,
      slide: 0,
      depth: [
        Math.max(0, ...places[INNER].map((p) => p.row)),
        Math.max(0, ...places[OUTER].map((p) => p.row)),
      ],
      marks: [marked(s, inner, t), marked(s, s.outer, t)],
    };
    return findField({
      origin: this.origin(s, zoom),
      base,
      places,
      away: s.node === null ? ((s.point ?? 0) > EDGE_LENGTH ? -1 : 1) : null,
      blocks:
        e === undefined
          ? []
          : [...this.world.blocks(zoom, s.node, e.view, s.road), ...this.others(e.beside, step)],
      land: this.world.land,
      homes: this.homes(s, t),
      zoom,
      before: fields[epoch - 1] ?? null,
    });
  }

  /** The direction from the place to the side outside, along its road. */
  private heading(s: Story): number {
    const edge = s.node === null ? s.edge : s.road;
    return edge === null ? -Math.PI / 4 : this.roadAngle(s, edge);
  }

  /** The direction of a road away from the place (on a road: towards its end `b`). */
  roadAngle(s: Story, edge: number): number {
    const ends = edgeEnds(this.world.map, edge);
    const e = this.world.map.edges[edge];
    if (ends === undefined || e === undefined) return -Math.PI / 4;
    const [a, b] = s.node !== null && e.b === s.node ? [ends.b, ends.a] : [ends.a, ends.b];
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  /** The roads the attackers came by until `t`, each with the time the first of them was there. */
  roads(s: Story, t = Infinity): Map<number, number> {
    const out = new Map<number, number>();
    if (s.road !== null) out.set(s.road, s.start);
    for (const u of s.units) {
      if (u.side !== s.outer || u.born > t) continue;
      const road = roadOf(u.keys[0]?.spot);
      if (road !== null) out.set(road.edge, Math.min(out.get(road.edge) ?? Infinity, u.born));
    }
    return out;
  }

  /** The cities whose land is the ground of this fight at `t`: its own, and the ends of the roads they came by. */
  private homes(s: Story, t: number): Set<number> {
    const out = new Set<number>();
    if (s.node !== null) out.add(s.node);
    for (const id of [s.edge, ...this.roads(s, t).keys()]) {
      const e = id === null ? undefined : this.world.map.edges[id];
      if (e !== undefined) out.add(e.a).add(e.b);
    }
    return out;
  }

  /** The line-ups that stood already when this one looked for its ground. */
  private others(beside: Story['epochs'][number]['beside'], step: number): Block[] {
    return beside.flatMap(({ story: o, epoch }) => {
      const e = o.epochs[epoch];
      if (e === undefined) return [];
      const p = this.origin(o, STEP ** step);
      const f = this.ground(o, epoch, step);
      return footprint(f, [e.places[foeOf(o.outer)], e.places[o.outer]]).map((foot) => ({
        x0: p.x + foot.x - foot.half,
        y0: p.y + foot.y - foot.half,
        x1: p.x + foot.x + foot.half,
        y1: p.y + foot.y + foot.half,
        w: 2.4,
      }));
    });
  }

  // --- Who waits ----------------------------------------------------------------------------------------

  /**
   * Where the pieces are drawn that a line-up holds back on their roads, world units, by id; who stands
   * where the match has it is not among them.
   */
  held(t: number): Map<string, Held> {
    const holds = new Map<string, Hold[]>();
    for (const story of this.stories)
      for (const walker of story.waiting.values()) {
        if (walker.how === 'joined' || walker.how === 'lost') continue;
        const known = holds.get(walker.id);
        if (known === undefined) holds.set(walker.id, [{ story, walker }]);
        else known.push({ story, walker });
      }
    const out = new Map<string, Held>();
    for (const [id, list] of holds) {
      const { at: p, off, pointer } = this.heldAt(list, t);
      const there = list.every(({ walker }) => walker.how === 'arrived');
      if (off > 0.25 || (pointer < 1 && !there)) out.set(id, { ...p, pointer });
    }
    return out;
  }

  /** The place of a piece held by `holds` (the one farthest back counts) and how far that is from its own. */
  private heldAt(
    holds: readonly Hold[],
    t: number,
  ): { readonly at: Point; readonly off: number; readonly pointer: number } {
    let best = { at: { x: 0, y: 0 }, off: -Infinity, pointer: 1 };
    for (const { story, walker } of holds) {
      const left = this.leftOf(story, walker);
      const wait = this.waitAt(story, walker, t);
      const back = Math.max(0, wait.left - left);
      const grip = this.grip(story, walker, t);
      const off = back * grip;
      if (off > best.off)
        best = {
          at: this.onRoad(
            story,
            walker,
            left + off,
            wait.aside * clamp(back / POINTER_GOES) * grip,
          ),
          off,
          pointer: this.pointerOf(story, walker, left + off, off),
        };
    }
    return best;
  }

  /** How much of the pointer of a figure shows `left` world units before the end of its way, held back by `off`. */
  private pointerOf(s: Story, w: Waiting, left: number, off: number): number {
    if (!w.figure) return 1;
    // Its own city: the pointer goes at the edge.
    if (this.inward(s, w))
      return clamp(
        (left - (this.ringOf(s) + walkerFront(w, this.zoom)) / this.zoom) / POINTER_GOES,
      );
    return this.stopOf(s, w, s.epochs.length - 1).blind ? 1 - clamp(off / POINTER_GOES) : 1;
  }

  /** Whether a piece walks into its own city; from far out the helmet of its side stands there. */
  private inward(s: Story, w: Waiting): boolean {
    return s.node !== null && w.side !== s.outer && !this.far;
  }

  /** How firmly a line-up holds a piece back: it takes hold as it opens, and lets go as its survivors go. */
  private grip(s: Story, w: Waiting, t: number): number {
    if (this.still) return t < s.free + BEAT.walk ? 1 : 0;
    const since = Math.max(w.since, s.start);
    const on = s.under ? 1 : easeTravel(clamp((t - since) / BEAT.open));
    return on * (1 - easeTravel(clamp((t - s.free) / BEAT.walk)));
  }

  /** From a piece to the end of its way (the middle of the place, the meeting point), world units. */
  private leftOf(s: Story, w: Waiting): number {
    return ((w.toB ? 1 : -1) * (this.endOf(s, w) - w.pos) * this.lengthOf(w.edge)) / EDGE_LENGTH;
  }

  private endOf(s: Story, w: Waiting): number {
    if (s.node === null) return (s.point ?? EDGE_LENGTH) / 2;
    return w.toB ? EDGE_LENGTH : 0;
  }

  private lengthOf(edge: number): number {
    const ends = edgeEnds(this.world.map, edge);
    return ends === undefined ? 0 : Math.hypot(ends.b.x - ends.a.x, ends.b.y - ends.a.y);
  }

  /** The point of the lane of a piece `left` world units before the end of its way, `aside` to its right. */
  private onRoad(s: Story, w: Waiting, left: number, aside = 0): Point {
    const ends = edgeEnds(this.world.map, w.edge);
    if (ends === undefined) return { x: 0, y: 0 };
    const share = (left / Math.max(1, this.lengthOf(w.edge))) * EDGE_LENGTH;
    const pos = this.endOf(s, w) - (w.toB ? share : -share);
    const p = roadPosition(ends.a, ends.b, w.fromA, w.fromA ? pos : EDGE_LENGTH - pos);
    if (aside === 0) return p;
    const by = (w.toB ? aside : -aside) / Math.max(1, this.lengthOf(w.edge));
    return { x: p.x - (ends.b.y - ends.a.y) * by, y: p.y + (ends.b.x - ends.a.x) * by };
  }

  /** Where a piece waits at `t`, world units: it makes room for every arrival. */
  private waitAt(s: Story, w: Waiting, t: number): Pick<Stop, 'left' | 'aside'> {
    const share = (since: number): number =>
      this.still ? 1 : easeTravel(clamp((t - since) / BEAT.open));
    let [wait, aside] = [0, 0];
    for (const [n, e] of s.epochs.entries()) {
      if (n > 0 && e.t > t) break;
      const stop = this.stopOf(s, w, n);
      const q = n === 0 ? 1 : share(e.t);
      wait = mix(wait, stop.left, q);
      aside = mix(aside, stop.aside, q);
    }
    if (wait <= 0 && aside === 0) return { left: 0, aside: 0 };
    const { most, length } = this.stopsOf(s, w);
    for (const o of s.waiting.values()) {
      if (o === w) break;
      if (o.edge !== w.edge || o.toB !== w.toB || o.how === 'lost') continue;
      wait += length * (o.how === 'joined' && o.gone <= t ? 1 - share(o.gone) : 1);
    }
    // A queue longer than the road goes on beside it.
    const over = Math.max(0, wait - most);
    return { left: wait - over, aside: aside + (aside < 0 ? -over : over) };
  }

  private stopsOf(s: Story, w: Waiting): Stops {
    const known = this.stops.get(w);
    if (known?.zoom === this.zoom) return known;
    const z = this.zoom;
    const e = this.world.map.edges[w.edge];
    const from = w.toB ? e?.a : e?.b;
    const half = walkerHalf(w, z);
    const ring = from === undefined ? 0 : edgeRadius(this.world.radiusOf(from), z);
    const whole =
      s.node === null ? (w.toB ? this.endOf(s, w) : EDGE_LENGTH - this.endOf(s, w)) : EDGE_LENGTH;
    const ends = edgeEnds(this.world.map, w.edge);
    const l = Math.max(1, this.lengthOf(w.edge));
    const way = w.toB ? 1 : -1;
    const ahead =
      ends === undefined
        ? { x: 1, y: 0 }
        : { x: ((ends.b.x - ends.a.x) / l) * way, y: ((ends.b.y - ends.a.y) / l) * way };
    const boxes = walkerBoxes(w, z, ahead);
    const size = (lo: 'x0' | 'y0', hi: 'x1' | 'y1'): number =>
      Math.max(...boxes.map((b) => b[hi])) - Math.min(...boxes.map((b) => b[lo]));
    const across = Math.abs(ahead.x) * size('x0', 'x1') + Math.abs(ahead.y) * size('y0', 'y1');
    const stops = {
      zoom: z,
      boxes,
      // A short road: it waits at the edge of the city it has left.
      most: Math.max(0, (whole / EDGE_LENGTH) * l - (ring + half) / z),
      length: (across * WAIT.queue) / z,
      by: new Map<number, Stop>(),
    };
    this.stops.set(w, stops);
    return stops;
  }

  /** How far before the end of its way a piece stops for the ground of the arrival `n`, world units. */
  private stopOf(s: Story, w: Waiting, n: number): Stop {
    const { boxes, most, by } = this.stopsOf(s, w);
    const z = this.zoom;
    const ground = this.field(s, n);
    const known = by.get(n);
    if (known?.ground.axis === ground.axis && known.ground.push === ground.push) return known;
    const e = s.epochs[n];
    const o = this.origin(s);
    const outer = w.side === s.outer;
    const outside = s.node !== null && (outer || this.far);
    const keep = this.feet(s, n).map((b): Box & { air: number } => ({ ...b, air: WAIT.air }));
    // A defender walks into its city and comes out of it to its line, at most past the shoulder of it; an
    // attacker stays outside, clear of the name and the signs.
    const inward = this.inward(s, w);
    if (inward) for (const b of keep) b.air = -WAIT.air;
    if (outside && outer && e !== undefined)
      for (const b of this.world.signs(z, s.node, e.view, s.road).all)
        keep.push({ ...b, air: w.plate === null ? WAIT.air : WAIT.plate });
    const least = outside ? (this.ringOf(s) + WAIT.air + walkerFront(w, z)) / z : 0;
    const to = (d: number, aside = 0): Point => {
      const p = this.onRoad(s, w, d, aside);
      return { x: p.x * z - o.x, y: p.y * z - o.y };
    };
    const body = inward ? boxes.slice(0, 1) : boxes;
    let left = stopBefore(body, to, keep, most, Math.min(least, most));
    let aside = 0;
    if (!inward && !clearOf(body, to(left), keep)) {
      const room = [...keep, ...this.behind(s, w, e?.view)];
      const was = n === 0 ? null : this.stopOf(s, w, n - 1);
      const dry = (l: number, by: number): boolean => {
        const p = this.onRoad(s, w, l, by);
        return this.world.land(p.x, p.y) !== WATER;
      };
      // It stays where it is while there is room, or on that side of the road at least: it does not cross
      // its own line to wait again. On land, when there is any.
      const spot =
        was !== null && was.aside !== 0 && clearOf(body, to(was.left, was.aside), room)
          ? was
          : (besideRoad(
              body,
              to,
              room,
              most,
              (l, by) => by * (was?.aside ?? 0) >= 0 && dry(l, by),
            ) ??
            besideRoad(body, to, room, most, dry) ??
            besideRoad(body, to, room, most));
      if (spot !== null) ({ left, aside } = spot);
    }
    // On a short road there is no room for the pointer before the line.
    const blind = w.figure && !clearOf(body, to(left, aside), keep);
    const stop = { ground, left, aside, blind };
    by.set(n, stop);
    return stop;
  }

  /** The city a piece has left, its name and its signs, CSS px round the place of the fight. */
  private behind(s: Story, w: Waiting, view: View | undefined): (Box & { air: number })[] {
    const e = this.world.map.edges[w.edge];
    const node = this.world.map.nodes[(w.toB ? e?.a : e?.b) ?? -1];
    if (node === undefined || view === undefined) return [];
    const [z, o] = [this.zoom, this.origin(s)];
    const [x, y] = [node.x * z - o.x, node.y * z - o.y];
    const half = edgeRadius(this.world.radiusOf(node.id), z) * 0.85;
    const body = { x0: -half, y0: -half, x1: half, y1: half };
    return [body, ...this.world.signs(z, node.id, view, null).all].map((b) => ({
      x0: b.x0 + x,
      y0: b.y0 + y,
      x1: b.x1 + x,
      y1: b.y1 + y,
      air: 1,
    }));
  }

  /** The room of everybody in the line-up, CSS px round the place. */
  private feet(s: Story, n: number): Box[] {
    const e = s.epochs[n];
    if (e === undefined) return [];
    const sides = [e.places[foeOf(s.outer)], e.places[s.outer]] as const;
    const feet = this.far
      ? ([foeOf(s.outer), s.outer] as const).map((side) => ({
          ...this.farPose(s, side),
          half: walkerHalf({ units: e.places[side].length }, this.zoom),
        }))
      : footprint(this.field(s, n), sides);
    return feet.map((f) => ({
      x0: f.x - f.half,
      y0: f.y - f.half,
      x1: f.x + f.half,
      y1: f.y + f.half,
    }));
  }

  // --- Poses ------------------------------------------------------------------------------------------

  poseOf(s: Story, u: Unit, t: number): Pose {
    if (this.far) return this.farPose(s, u.side);
    return this.track(s, u.side, u.keys, u.helm === null ? t : Math.min(t, u.helm.t0), null);
  }

  /** Where a unit was hit at `t`, in its place of the line-up from far out too (`Story.fallen`). */
  lostPose(s: Story, u: Unit, t: number): Pose {
    return this.track(s, u.side, u.keys, t, null);
  }

  helmPose(s: Story, h: Helm, t: number): Pose {
    return this.track(s, h.side, h.keys, t, h);
  }

  /** From far out: somebody who has joined on its way from where it waited to the helmet of its side. */
  joinPose(s: Story, u: Unit, t: number): Pose | null {
    const [first] = u.keys;
    if (first?.spot.at !== 'wait' || t >= u.born + BEAT.open) return null;
    const to = this.farPose(s, u.side);
    const from = this.spotAt(s, u.side, first.spot, null);
    const q = easeTravel(clamp((t - u.born) / BEAT.open));
    return { ...to, ...along(this.way(s, u.side, first, from, to, s.epochs.length - 1), q) };
  }

  /** The way of a unit from where it waited to its place: round the enemy's line and round the city. */
  private way(s: Story, side: PlayerId, key: Key, a: Point, b: Point, epoch: number): Point[] {
    const ends = [a.x, a.y, b.x, b.y].map((x) => x.toFixed(1)).join();
    const known = this.ways.get(key);
    if (known?.ends === ends) return known.way;
    const k = lineScale(this.zoom);
    const way = wayRound(
      a,
      b,
      this.ringOf(s) + (WAIT.air + WAIT.berth) * k,
      this.wall(s, side, epoch),
    );
    this.ways.set(key, { ends, way });
    return way;
  }

  /** The enemies of `side` in the line-up, as one box along its axis with room for a helmet round it. */
  private wall(s: Story, side: PlayerId, epoch: number): Wall | null {
    const foe = foeOf(side);
    const berth = WAIT.berth * lineScale(this.zoom);
    const f = this.field(s, epoch);
    const axis = this.far ? this.farAxis(s) : f.axis;
    const none: readonly [] = [];
    const places = s.epochs[epoch]?.places[foe] ?? none;
    const half = walkerHalf({ units: places.length }, this.zoom);
    const feet = this.far
      ? [{ ...this.farPose(s, foe), half }]
      : footprint(f, foe === s.outer ? [none, places] : [places, none]);
    if (feet.length === 0) return null;
    const [c, n] = [Math.cos(axis), Math.sin(axis)];
    const xs = feet.map((p) => p.x * c + p.y * n);
    const ys = feet.map((p) => p.y * c - p.x * n);
    const room = (feet[0]?.half ?? 0) + berth;
    return {
      axis,
      x0: Math.min(...xs) - room,
      x1: Math.max(...xs) + room,
      y0: Math.min(...ys) - room,
      y1: Math.max(...ys) + room,
    };
  }

  /**
   * Where the attacker stands from far out: at its road, turned round the edge of the city until its
   * helmet is clear of the figure of the room at the foot, whether that shows now or not.
   */
  private farAxis(s: Story): number {
    const known = this.axes.get(s);
    if (known?.zoom === this.zoom) return known.axis;
    const axis = this.heading(s);
    const view = s.epochs[0]?.view;
    let turned = axis;
    if (s.node !== null && view !== undefined) {
      const { figure: f } = this.world.signs(this.zoom, s.node, view, s.road);
      const units = s.epochs[0]?.places[s.outer].length ?? 0;
      const [helmet] = walkerBoxes({ units, plate: null, figure: false }, this.zoom, {
        x: 0,
        y: 0,
      });
      if (helmet !== undefined) turned = besideFigure(axis, this.gate(s), helmet, f);
    }
    this.axes.set(s, { zoom: this.zoom, axis: turned });
    return turned;
  }

  /** From the middle of the city to the helmet of an attacker from far out, px. */
  private gate(s: Story): number {
    const size = symbolScale(UNIT_SIDES[0], this.zoom) * this.zoom;
    return this.ringOf(s) + GATE_GAP * this.zoom + (UNIT_SIDES[0] / 2) * size;
  }

  /** The one helmet of a side from far out: the defender in the city, the attacker at its gate. */
  farPose(s: Story, side: PlayerId): Pose {
    const outer = side === s.outer;
    const axis = this.farAxis(s);
    const size = symbolScale(UNIT_SIDES[0], this.zoom) * this.zoom;
    const d = s.node === null ? (outer ? 1 : -1) * ROAD_APART * size : outer ? this.gate(s) : 0;
    return {
      x: Math.cos(axis) * d,
      y: Math.sin(axis) * d,
      s: lineScale(this.zoom),
      face: this.faceOf(s, side, axis),
    };
  }

  /** Which way a side looks: at the enemy; with the enemy straight above or below, its usual way. */
  private faceOf(s: Story, side: PlayerId, axis: number): number {
    const c = Math.cos(axis) * (s.outer === side ? -1 : 1);
    if (Math.abs(c) < 0.26) return side === this.world.me ? 1 : -1;
    return Math.sign(c);
  }

  /** Where somebody who walks `keys` is at `t`. */
  private track(
    s: Story,
    side: PlayerId,
    keys: readonly Key[],
    t: number,
    helm: Helm | null,
  ): Pose {
    // What is over leaves nothing behind: from the last place it has reached.
    const first = Math.max(
      0,
      keys.findLastIndex((key) => key.t0 <= t && key.t1 <= t),
    );
    let last = keys[first];
    let from: Spot = last?.spot ?? { at: 'centre' };
    let pose = this.spotAt(s, side, from, helm);
    for (const key of keys.slice(first + 1)) {
      if (key.t0 > t) break;
      const to = this.spotAt(s, side, key.spot, helm);
      const raw = key.t1 > key.t0 ? clamp((t - key.t0) / (key.t1 - key.t0)) : 1;
      const q = isAt(key.spot, 'slot') && isAt(from, 'slot') ? easeEngrave(raw) : easeTravel(raw);
      const way =
        from.at === 'wait' && key.spot.at === 'slot' && last !== undefined
          ? along(this.way(s, side, last, pose, to, key.spot.epoch), q)
          : null;
      pose = { ...this.between(s, pose, to, q, from, key.spot), ...way };
      from = key.spot;
      last = key;
    }
    return pose;
  }

  private spotAt(s: Story, side: PlayerId, spot: Spot, helm: Helm | null): Pose {
    const f = this.field(s, spot.at === 'slot' ? spot.epoch : s.epochs.length - 1);
    // From far out a helmet stands where `farPose` has it, whatever way the line-up would turn.
    const axis = this.far && spot.at !== 'slot' ? this.farAxis(s) : f.axis;
    const face = this.faceOf(s, side, axis);
    switch (spot.at) {
      case 'slot':
        return { ...standAt(f, s.outer === side ? OUTER : INNER, spot.slot), face };
      case 'gather':
        return helm === null ? { x: 0, y: 0, s: f.k, face } : this.gather(s, helm, spot.i, spot.n);
      case 'helm': {
        const o = this.origin(spot.story);
        const here = this.origin(s);
        const p = this.helmPose(spot.story, spot.helm, spot.t);
        return { x: o.x + p.x - here.x, y: o.y + p.y - here.y, s: f.k * 0.9, face };
      }
      case 'centre':
        return { x: 0, y: 0, s: f.k * 0.9, face: side === this.world.me ? 1 : -1 };
      case 'road': {
        const e = this.world.map.edges[spot.road.edge];
        const toB = s.node === null ? spot.road.pos * 2 <= (s.point ?? 0) : e?.b === s.node;
        return { ...this.roadPoint(s, spot.road, toB, 0), s: f.k * 0.9, face };
      }
      case 'wait': {
        const o = this.origin(s);
        const p = this.heldAt(spot.holds, spot.t).at;
        return { x: p.x * this.zoom - o.x, y: p.y * this.zoom - o.y, s: f.k * 0.9, face };
      }
      case 'mover': {
        const { road, toB } = spot.mover;
        if (road === null) return { x: 0, y: 0, s: f.k * 0.9, face };
        const back = s.node === null ? face : -face;
        return { ...this.roadPoint(s, road, toB, this.stood(s, helm)), s: f.k * 0.9, face: back };
      }
    }
  }

  /** The middle of where the units of a helmet stand; several helmets of a side keep apart. */
  private gather(s: Story, h: Helm, i: number, n: number): Pose {
    const known = this.gathered.get(h);
    if (known !== undefined) return known;
    const f = this.field(s);
    const all = h.units.map((u) => this.poseOf(s, u, h.t0));
    const sum = all.reduce((a, p) => ({ x: a.x + p.x, y: a.y + p.y }), { x: 0, y: 0 });
    const count = Math.max(1, all.length);
    const mean = { x: sum.x / count, y: sum.y / count };
    const axis = this.far ? this.farAxis(s) : f.axis;
    const [ax, ay] = [-Math.sin(axis), Math.cos(axis)];
    const across = mean.x * ax + mean.y * ay;
    const middle = this.far ? 0 : f.slide;
    const off = n === 1 ? 0 : middle - across + (i - (n - 1) / 2) * HELMS_APART * f.k;
    const pose = {
      x: mean.x + ax * off,
      y: mean.y + ay * off,
      s: f.k,
      face: this.faceOf(s, h.side, axis),
    };
    this.gathered.set(h, pose);
    return pose;
  }

  /** How far out a helmet that goes back waits for its group: where it stood, unless it was in the city. */
  private stood(s: Story, h: Helm | null): number {
    const first = h?.keys[0]?.spot;
    if (h === null || s.node === null || first?.at !== 'gather') return 0;
    if (h.keys.some((k) => k.spot.at === 'centre')) return 0;
    const p = this.gather(s, h, first.i, first.n);
    return Math.min(Math.hypot(p.x, p.y), AWAY * this.zoom);
  }

  /** A point of a road as the map draws a piece there, never nearer to the city than `least`. */
  private roadPoint(s: Story, road: OnRoad, toB: boolean, least: number): Point {
    const { map } = this.world;
    const ends = edgeEnds(map, road.edge);
    if (ends === undefined) return { x: 0, y: 0 };
    const o = this.origin(s);
    const w = roadPosition(ends.a, ends.b, toB, toB ? road.pos : EDGE_LENGTH - road.pos);
    const p = { x: w.x * this.zoom - o.x, y: w.y * this.zoom - o.y };
    if (s.node === null) return p;
    const from = Math.max(this.ringOf(s) + 16, least);
    if (Math.hypot(p.x, p.y) >= from) return p;
    const a = this.roadAngle(s, road.edge);
    return { x: Math.cos(a) * from, y: Math.sin(a) * from };
  }

  /** On the way: round the edge of the city for who comes from another side of it. */
  private between(s: Story, a: Pose, b: Pose, q: number, from: Spot, to: Spot): Pose {
    let x = mix(a.x, b.x, q);
    let y = mix(a.y, b.y, q);
    const round =
      (from.at === 'road' && to.at === 'slot') ||
      (from.at === 'gather' && (to.at === 'road' || to.at === 'mover'));
    if (s.node !== null && round) {
      const a0 = Math.atan2(a.y, a.x);
      let turn = Math.atan2(b.y, b.x) - a0;
      if (turn > Math.PI) turn -= 2 * Math.PI;
      if (turn < -Math.PI) turn += 2 * Math.PI;
      if (Math.abs(turn) > 0.6) {
        const r = Math.max(mix(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y), q), this.ringOf(s) + 18);
        x = Math.cos(a0 + turn * q) * r;
        y = Math.sin(a0 + turn * q) * r;
      }
    }
    return { x, y, s: mix(a.s, b.s, q), face: mix(a.face, b.face, clamp(q * 2.5)) };
  }
}

/** Somebody of `side` carries a chevron at the arrival at `t`: its helmets need the room for one. */
function marked(s: Story, side: PlayerId, t: number): boolean {
  return s.units.some(
    (u) =>
      u.side === side &&
      u.born <= t &&
      (at(u.up, t + 0.1)?.n ?? 0) + (at(u.down, t + 0.1)?.n ?? 0) > 0,
  );
}
