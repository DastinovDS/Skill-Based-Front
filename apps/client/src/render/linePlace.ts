/**
 * Where everybody of a line-up is at a time (#1077): the ground of every story (`lineGround.ts`), the
 * ways between its places, the big helmets of the end and the groups they follow. CSS px round the city
 * or the meeting point of the story. Pure, no PixiJS.
 */
import { easeEngrave, easeTravel } from '../theme/tokens.ts';
import { EDGE_LENGTH } from '../net/interpolate.ts';
import type { MapFile, PlayerId } from '../protocol.gen.ts';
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
import type { LandAt } from './lineLand.ts';
import { at, isAt, type Helm, type Key, type Spot, type Story, type Unit } from './lineStory.ts';
import { AWAY } from './lineTeller.ts';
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
/** The camera may change this much before the ground is searched again: nothing hops while it glides. */
const STALE = 1.15;

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;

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
  /** Names, signs, other cities and the points of the threats, CSS px of the map at `zoom`. */
  blocks(zoom: number, node: number | null): readonly Block[];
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

interface Kept {
  readonly zoom: number;
  readonly fields: Field[];
}

export class LinePlaces {
  zoom = 1;
  private stories: readonly Story[] = [];
  private readonly kept = new Map<Story, Kept>();
  private readonly gathered = new Map<Helm, Pose>();
  /** The stories whose ground is being searched now. */
  private readonly finding = new Set<Story>();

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
    for (const s of this.kept.keys())
      if (!stories.includes(s) && !lying.includes(s)) this.kept.delete(s);
    for (const h of this.gathered.keys())
      if (!stories.some((s) => s.helms.includes(h))) this.gathered.delete(h);
    if (this.far) return;
    // The ground is searched again for a new zoom, one story a frame.
    for (const s of stories) {
      const kept = this.kept.get(s);
      if (kept === undefined) continue;
      const step = zoom / kept.zoom;
      if (step <= STALE && step >= 1 / STALE) continue;
      this.kept.delete(s);
      this.gathered.clear();
      break;
    }
  }

  // --- The ground -------------------------------------------------------------------------------------

  /** The place of a story, CSS px of the map. */
  origin(s: Story): Point {
    const p = fightPoint(this.world.map, s.node, s.edge, s.point) ?? { x: 0, y: 0 };
    return { x: p.x * this.zoom, y: p.y * this.zoom };
  }

  /** The radius of the edge of the city, CSS px; 0 on a road. */
  ringOf(s: Story): number {
    return s.node === null ? 0 : edgeRadius(this.world.radiusOf(s.node), this.zoom);
  }

  /**
   * The ground a story stands on since its arrival `epoch`. From far out nobody stands there, but its
   * fallen lie there after it.
   */
  field(s: Story, epoch = s.epochs.length - 1): Field {
    let kept = this.kept.get(s);
    if (kept === undefined) {
      kept = { zoom: this.zoom, fields: [] };
      this.kept.set(s, kept);
    }
    if (kept.fields.length <= Math.max(0, epoch)) {
      this.finding.add(s);
      for (let i = kept.fields.length; i <= Math.max(0, epoch); i++)
        kept.fields.push(this.find(s, i));
      this.finding.delete(s);
    }
    const f = kept.fields[Math.max(0, epoch)] as Field;
    return kept.zoom === this.zoom ? f : rescale(f, this.ringOf(s), lineScale(this.zoom));
  }

  private find(s: Story, epoch: number): Field {
    const e = s.epochs[epoch] ?? s.epochs[0];
    const inner = foeOf(s.outer);
    const places = [e?.places[inner] ?? [], e?.places[s.outer] ?? []] as const;
    const t = e?.t ?? s.start;
    const base: Field = {
      axis: this.heading(s),
      ring: this.ringOf(s),
      k: lineScale(this.zoom),
      push: 0,
      slide: 0,
      depth: [
        Math.max(0, ...places[INNER].map((p) => p.row)),
        Math.max(0, ...places[OUTER].map((p) => p.row)),
      ],
      marks: [marked(s, inner, t), marked(s, s.outer, t)],
    };
    return findField({
      origin: this.origin(s),
      base,
      places,
      away: s.node === null ? ((s.point ?? 0) > EDGE_LENGTH ? -1 : 1) : null,
      blocks: [...this.world.blocks(this.zoom, s.node), ...this.others(s, t)],
      land: this.world.land,
      homes: this.homes(s),
      zoom: this.zoom,
      before: epoch === 0 ? null : (this.kept.get(s)?.fields[epoch - 1] ?? null),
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

  /** The roads the attackers came by, each with the time the first of them was there. */
  roads(s: Story): Map<number, number> {
    const out = new Map<number, number>();
    if (s.road !== null) out.set(s.road, s.start);
    for (const u of s.units) {
      if (u.side !== s.outer) continue;
      const spot = u.keys[0]?.spot;
      if (spot?.at === 'road')
        out.set(spot.road.edge, Math.min(out.get(spot.road.edge) ?? Infinity, u.born));
    }
    return out;
  }

  /** The cities whose land is the ground of this fight: its own, and the ends of the roads they came by. */
  private homes(s: Story): Set<number> {
    const out = new Set<number>();
    if (s.node !== null) out.add(s.node);
    for (const id of [s.edge, ...this.roads(s).keys()]) {
      const e = id === null ? undefined : this.world.map.edges[id];
      if (e !== undefined) out.add(e.a).add(e.b);
    }
    return out;
  }

  /** The line-ups that stand already at `t`. */
  private others(s: Story, t: number): Block[] {
    const out: Block[] = [];
    for (const o of this.stories) {
      if (o === s || o.start > t || o.calm < t || (o.start === t && o.key > s.key)) continue;
      // Two that look for a place in the same moment: the second one gives way.
      const most = this.finding.has(o) ? (this.kept.get(o)?.fields.length ?? 0) - 1 : Infinity;
      if (most < 0) continue;
      const n = Math.min(most, Math.max(0, o.epochs.filter((e) => e.t <= t).length - 1));
      const e = o.epochs[n];
      if (e === undefined) continue;
      const p = this.origin(o);
      for (const f of footprint(this.field(o, n), [e.places[foeOf(o.outer)], e.places[o.outer]]))
        out.push({
          x0: p.x + f.x - f.half,
          y0: p.y + f.y - f.half,
          x1: p.x + f.x + f.half,
          y1: p.y + f.y + f.half,
          w: 2.4,
        });
    }
    return out;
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

  /** The one helmet of a side from far out: the defender in the city, the attacker at its gate. */
  farPose(s: Story, side: PlayerId): Pose {
    const outer = side === s.outer;
    const axis = this.heading(s);
    const size = symbolScale(UNIT_SIDES[0], this.zoom) * this.zoom;
    const d =
      s.node === null
        ? (outer ? 1 : -1) * ROAD_APART * size
        : outer
          ? this.ringOf(s) + GATE_GAP * this.zoom + (UNIT_SIDES[0] / 2) * size
          : 0;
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
    let from: Spot = keys[0]?.spot ?? { at: 'centre' };
    let pose = this.spotAt(s, side, from, helm);
    for (const key of keys.slice(1)) {
      if (key.t0 > t) break;
      const to = this.spotAt(s, side, key.spot, helm);
      const raw = key.t1 > key.t0 ? clamp((t - key.t0) / (key.t1 - key.t0)) : 1;
      const q = isAt(key.spot, 'slot') && isAt(from, 'slot') ? easeEngrave(raw) : easeTravel(raw);
      pose = this.between(s, pose, to, q, from, key.spot);
      from = key.spot;
    }
    return pose;
  }

  private spotAt(s: Story, side: PlayerId, spot: Spot, helm: Helm | null): Pose {
    const f = this.field(s, spot.at === 'slot' ? spot.epoch : s.epochs.length - 1);
    // From far out a helmet stands where `farPose` has it, whatever way the line-up would turn.
    const axis = this.far && spot.at !== 'slot' ? this.heading(s) : f.axis;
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
    const axis = this.far ? this.heading(s) : f.axis;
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
