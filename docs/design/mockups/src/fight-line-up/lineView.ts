/**
 * Draws the line-ups: one small helmet of the client per unit, its chevrons, the shots between them, and
 * the big helmets with a number the survivors gather under. Helmets, chevrons and the heads of bonus
 * shots are the client's own baked sprites, the big helmets its `Token`; one `Graphics` carries the
 * lines of the shots.
 */
import { Container, Graphics } from 'pixi.js';
import type { MapFile } from '@client/protocol.gen.ts';
import type { BakedSprite, BakeSpec, SpriteCache } from '@client/render/bake.ts';
import { chevronBadgeSpec, helmetChipSpec, octagramSpec, OCTA_LOOK } from '@client/render/bakedShapes.ts';
import { symbolScale } from '@client/render/camera.ts';
import { fitReach, ringRadius, vpBadgeAt } from '@client/render/cityLayout.ts';
import { helmetFit } from '@client/render/helmetFit.ts';
import { EntityKit, Token } from '@client/render/shapes.ts';
import { edgeEnds, fightPoint, roadPosition } from '@client/render/layout.ts';
import { archPoint, easeInOut, easeOut, easeOutQuad, etchPoints, headDirection, octaAngles } from '@client/render/parryLayout.ts';
import { CASING, DARK_PLATE, FINE_RING, INK, RIBBON_ENGRAVED, WARN } from '@client/render/style.ts';
import { easeEngrave, easeSettle, easeTravel } from '@client/theme/tokens.ts';
import { footprint, standAt, type Field, type Pt, type Stand } from './ground.ts';
import { look, onNow, WATER, type Box } from './look.ts';
import { at, BEAT, type Fx, type Helm, type Key, type Side, type Spot, type Story, type Unit } from './story.ts';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;

export interface Pose extends Stand {
  /** -1 looks left, 1 looks right; in between it turns. */
  readonly face: number;
}

/** The size of the chevrons at scale 1, css px. */
const CHEVRON = 10;

export class LineView {
  private readonly layer = new Container({ label: 'line-ups' });
  private readonly under = new Graphics();
  private readonly helmets = new Container();
  private readonly lines = new Graphics();
  private readonly marks = new Container();
  private readonly crowd = new Container();
  private readonly kit: EntityKit;
  private readonly tokens = new Map<Helm, Token>();
  private readonly pools: Record<'helmets' | 'marks', { list: BakedSprite[]; used: number }> = {
    helmets: { list: [], used: 0 },
    marks: { list: [], used: 0 },
  };
  private readonly fields = new Map<string, Field>();
  /** The way out of the charges the plains take (`wayOut`). */
  private readonly outs = new Map<string, number>();
  private key = '';
  private zoom = 1;
  private resolution = 1;
  /** How many sprites the last frame drew, for the costs. */
  sprites = 0;

  constructor(
    parent: Container,
    private readonly map: MapFile,
    private readonly cache: SpriteCache,
    private readonly radiusOf: (node: number) => number,
    private readonly colors: readonly [number, number],
  ) {
    this.kit = new EntityKit(0, cache, null, colors);
    this.layer.addChild(this.under, this.helmets, this.crowd, this.lines, this.marks);
    parent.addChild(this.layer);
  }

  destroy(): void {
    this.layer.destroy({ children: true });
    this.kit.destroy();
  }

  /** Over what the client's effects draw round a city (the amber ring of a warning lay over the units). */
  raise(): void {
    const parent = this.layer.parent;
    if (parent !== null && parent.children.at(-1) !== this.layer) parent.addChild(this.layer);
  }

  // --- Where ------------------------------------------------------------------------------------------

  /** The place of a story, css px of the map. */
  private origin(s: Story): Pt {
    const p = fightPoint(this.map, s.node, s.edge, s.point) ?? { x: 0, y: 0 };
    return { x: p.x * this.zoom, y: p.y * this.zoom };
  }

  private ringOf(s: Story): number {
    return s.node === null ? 0 : ringRadius(this.radiusOf(s.node)) * this.zoom;
  }

  /** The side that stands outside: the attacker, on a road the one on the end `b`. */
  private outer(s: Story): Side {
    if (s.node !== null) return s.attacker ?? 1;
    return this.fromB(s);
  }

  private fromB(s: Story): Side {
    // The own side stands on the end it came from.
    const own = s.units.find((u) => u.side === 0)?.keys[0]?.spot;
    const road = own?.at === 'road' ? own.road.pos : 0;
    const foe = s.units.find((u) => u.side === 1)?.keys[0]?.spot;
    const other = foe?.at === 'road' ? foe.road.pos : 1000;
    return road > other ? 0 : 1;
  }

  /** The direction from the place to the side outside, along its road. */
  private heading(s: Story): number {
    const edge = s.node === null ? s.edge : s.road;
    const ends = edge === null ? undefined : edgeEnds(this.map, edge);
    const e = edge === null ? undefined : this.map.edges[edge];
    if (ends === undefined || e === undefined) return -Math.PI / 4;
    const [a, b] = s.node !== null && e.b === s.node ? [ends.b, ends.a] : [ends.a, ends.b];
    return Math.atan2(b.y - a.y, b.x - a.x);
  }

  /**
   * Finds the ground of a line-up: across the road the attack came by, turned, moved out or to the side
   * a little (on a road: along it) where it would stand on water, on the land of a third city, over a
   * name, a lozenge, another city or another line-up. Found once per contact and per arrival of a
   * group, so nothing drifts while the fight goes on.
   */
  field(s: Story, epoch: number): Field {
    const key = `${s.key}:${String(epoch)}`;
    const known = this.fields.get(key);
    if (known !== undefined) return known;
    const e = s.epochs[epoch] ?? s.epochs[0];
    const outer = this.outer(s);
    const inner = (1 - outer) as Side;
    const heading = this.heading(s);
    const places = [e?.places[inner] ?? [], e?.places[outer] ?? []] as const;
    const depth = places.map((list) => Math.max(0, ...list.map((p) => p.row))) as [number, number];
    const base: Field = {
      axis: heading,
      ring: this.ringOf(s),
      k: clamp(1.08 * Math.sqrt(this.zoom), 0.95, 1.4),
      push: 0,
      slide: 0,
      depth,
      marks: [this.marked(s, inner, e?.t ?? 0), this.marked(s, outer, e?.t ?? 0)],
    };
    const o = this.origin(s);
    const blocks = this.blocks(s, epoch).filter((b) => b.x1 > o.x - 260 && b.x0 < o.x + 260 && b.y1 > o.y - 260 && b.y0 < o.y + 260);
    const home = this.homes(s);
    const cost = (f: Field): number => {
      let sum = 0;
      for (const p of footprint(f, places)) {
        const x = p.x + o.x;
        const y = p.y + o.y;
        for (const b of blocks) {
          const dx = Math.min(x + p.half, b.x1) - Math.max(x - p.half, b.x0);
          const dy = Math.min(y + p.half * 0.8, b.y1) - Math.max(y - p.half * 1.3, b.y0);
          if (dx > 0 && dy > 0) sum += dx * dy * b.w;
        }
        // Where its feet are: water, or the land of a city that has no part in the fight.
        for (const [dx, dy] of [[0, 6 * f.k], [-7 * f.k, 0], [7 * f.k, 0]] as const) {
          const land = look.land((x + dx) / this.zoom, (y + dy) / this.zoom);
          if (land === WATER) sum += 90;
          else if (land !== null && !home.has(land)) sum += 55;
        }
      }
      return sum;
    };
    let best = base;
    let least = cost(base);
    const before = this.fields.get(`${s.key}:${String(epoch - 1)}`);
    const try1 = (f: Field, price: number): void => {
      const drift = before === undefined ? 0 : (Math.abs(f.axis - before.axis) * 300 + Math.abs(f.push - before.push) * 8 + Math.abs(f.slide - before.slide) * 8);
      if (price + drift >= least - 0.5) return;
      const c = cost(f) + price + drift;
      if (c < least - 0.5) {
        least = c;
        best = f;
      }
    };
    if (before !== undefined) least += 1e6;
    if (s.node !== null) {
      for (let d = -11; d <= 11; d++)
        for (let out = 0; out <= 4; out++)
          for (let side = -3; side <= 3; side++)
            try1({ ...base, axis: heading + (d * 5 * Math.PI) / 180, push: out * 7 * base.k, slide: side * 9 * base.k }, d * d * 5 + out * 30 + side * side * 12);
    } else {
      // Away from the nearer end first: the other way the line-up would cross the city there.
      const way = s.point !== null && s.point > 1000 ? -1 : 1;
      for (let on = -4; on <= 12; on++)
        for (let side = -2; side <= 2; side++)
          try1({ ...base, push: way * on * 7 * base.k, slide: side * 9 * base.k }, Math.abs(on) * (on < 0 ? 26 : 13) + side * side * 14);
    }
    this.fields.set(key, best);
    return best;
  }

  /** The cities whose land is the ground of this fight: its own, and the ends of the roads they came by. */
  private homes(s: Story): Set<number> {
    const out = new Set<number>();
    if (s.node !== null) out.add(s.node);
    for (const id of [s.edge, ...this.roads(s).keys()]) {
      const e = id === null ? undefined : this.map.edges[id];
      if (e !== undefined) out.add(e.a).add(e.b);
    }
    return out;
  }

  private marked(s: Story, side: Side, t: number): boolean {
    return s.units.some((u) => u.side === side && u.born <= t && (at(u.up, t + 0.1)?.n ?? 0) + (at(u.down, t + 0.1)?.n ?? 0) > 0);
  }

  /** What a line-up should not cover, css px of the map, with a weight. */
  private blocks(s: Story, epoch: number): (Box & { w: number })[] {
    const z = this.zoom;
    const out: (Box & { w: number })[] = [];
    for (const [id, b] of look.names) {
      const n = this.map.nodes[id];
      if (n === undefined) continue;
      out.push({ ...b, w: id === s.node ? 3 : 2.2 });
    }
    const round = (x: number, y: number, r: number, w: number): void => {
      out.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r, w });
    };
    for (const n of this.map.nodes) {
      const r = this.radiusOf(n.id);
      if (n.vp > 0 && n.kind !== 'province') {
        const v = vpBadgeAt(r);
        round((n.x + v.x) * z, (n.y + v.y) * z, 10 * z, 3);
      }
      if (n.id !== s.node) round(n.x * z, n.y * z, ringRadius(r) * z * 0.9, 2);
    }
    for (const p of look.threats) round(p.x * z, p.y * z, 6, 1.4);
    // The line-ups that stand already.
    const t = s.epochs[epoch]?.t ?? s.start;
    for (const other of look.stories) {
      if (other === s || other.start > t || other.calm < t || (other.start === t && other.key > s.key)) continue;
      const o = this.origin(other);
      const n = other.epochs.filter((e) => e.t <= t).length - 1;
      const last = other.epochs[Math.max(0, n)] ?? other.epochs[0];
      const far = this.outer(other);
      const places = [last?.places[(1 - far) as Side] ?? [], last?.places[far] ?? []] as const;
      for (const p of footprint(this.field(other, Math.max(0, n)), places))
        out.push({ x0: o.x + p.x - p.half, y0: o.y + p.y - p.half, x1: o.x + p.x + p.half, y1: o.y + p.y + p.half, w: 2.4 });
    }
    return out;
  }

  // --- Poses ------------------------------------------------------------------------------------------

  /** How far out a helmet that goes back waits for its group: where it stood in the line-up (`Story.away`). */
  private reach(s: Story, units: readonly Unit[], t: number): number {
    const h = units[0]?.helm;
    if (h === null || h === undefined || s.node === null || h.keys.some((k) => k.spot.at === 'centre')) return 0;
    const p = this.spotAt(s, h.side, h.keys[0]!.spot, t, units);
    return Math.hypot(p.x, p.y) * (1 - 0.25 * clamp((t - h.gone + 6) / 6));
  }

  private roadPoint(s: Story, edge: number, pos: number, owner: Side, out: boolean, least = 0): Pt {
    const ends = edgeEnds(this.map, edge);
    const e = this.map.edges[edge];
    if (ends === undefined || e === undefined) return { x: 0, y: 0 };
    const o = this.origin(s);
    // The client draws an own group a little to its right of the road.
    const fromA = owner === 0 ? out === (s.node === null || e.a === s.node) : true;
    const w = owner === 0 ? roadPosition(ends.a, ends.b, fromA, fromA ? pos : 1000 - pos, undefined) : { x: mix(ends.a.x, ends.b.x, pos / 1000), y: mix(ends.a.y, ends.b.y, pos / 1000) };
    const p = { x: w.x * this.zoom - o.x, y: w.y * this.zoom - o.y };
    const ring = this.ringOf(s);
    const d = Math.hypot(p.x, p.y);
    const from = Math.max(ring + 16, least);
    if (s.node === null || d >= from) return p;
    const far = e.a === s.node ? ends.b : ends.a;
    const a = Math.atan2(far.y * this.zoom - o.y, far.x * this.zoom - o.x);
    return { x: Math.cos(a) * from, y: Math.sin(a) * from };
  }

  /** Which way a side looks: at the enemy; with the enemy straight above or below, its usual way. */
  private faceOf(s: Story, side: Side, f: Field): number {
    const c = Math.cos(f.axis) * (this.outer(s) === side ? -1 : 1);
    if (Math.abs(c) < 0.26) return side === 0 ? 1 : -1;
    return Math.sign(c);
  }

  private spotAt(s: Story, side: Side, spot: Spot, t: number, units: readonly Unit[] = []): Pose {
    const last = s.epochs.length - 1;
    const f = this.field(s, spot.at === 'slot' ? spot.epoch : Math.max(0, last));
    const face = this.faceOf(s, side, f);
    switch (spot.at) {
      case 'slot':
        return { ...standAt(f, this.outer(s) === side, spot.slot), face };
      case 'gather': {
        // The middle of where they stand; several helmets of a side keep a helmet's room between them.
        const at = units.map((u) => this.poseOf(s, u, u.helm?.t0 ?? t));
        const x = at.reduce((n, p) => n + p.x, 0) / Math.max(1, at.length);
        const y = at.reduce((n, p) => n + p.y, 0) / Math.max(1, at.length);
        const off = (spot.i - (spot.n - 1) / 2) * 36 * f.k;
        const m = spot.n === 1 ? 0 : (x * -Math.sin(f.axis) + y * Math.cos(f.axis) - f.slide);
        return { x: x - Math.sin(f.axis) * (off - m), y: y + Math.cos(f.axis) * (off - m), s: f.k, face };
      }
      case 'helm': {
        const h = spot.helm;
        const o = this.origin(spot.story);
        const p = this.track(spot.story, h.side, h.keys, spot.t, h.units);
        const here = this.origin(s);
        return { x: o.x + p.x - here.x, y: o.y + p.y - here.y, s: f.k * 0.9, face };
      }
      case 'centre':
        return { x: 0, y: 0, s: f.k * 0.9, face: side === 0 ? 1 : -1 };
      case 'road': {
        const i = Math.floor(t);
        const live = spot.track === undefined ? spot.road : (spot.track[clamp(i, 0, spot.track.length - 1)] ?? spot.road);
        const next = spot.track?.[i + 1];
        const pos = next === null || next === undefined || next.edge !== live.edge ? live.pos : mix(live.pos, next.pos, t - i);
        const leaves = spot.track !== undefined;
        const least = units.length === 0 ? 0 : this.reach(s, units, t);
        return { ...this.roadPoint(s, live.edge, pos, side, leaves, least), s: f.k * 0.9, face: leaves && s.node !== null ? -face : face };
      }
    }
  }

  /** Where somebody who walks `keys` is at `t`. */
  private track(s: Story, side: Side, keys: readonly Key[], t: number, units: readonly Unit[] = []): Pose {
    let prev = keys[0]?.spot ?? { at: 'centre' as const };
    let pose = this.spotAt(s, side, prev, t, units);
    for (const key of keys.slice(1)) {
      if (key.t0 > t) break;
      const to = this.spotAt(s, side, key.spot, t, units);
      const raw = clamp((t - key.t0) / Math.max(0.01, key.t1 - key.t0));
      const q = key.spot.at === 'slot' && prev.at === 'slot' ? easeEngrave(raw) : easeTravel(raw);
      pose = this.between(s, side, pose, to, q, prev, key.spot);
      prev = key.spot;
    }
    return pose;
  }

  poseOf(s: Story, u: Unit, t: number): Pose {
    return this.track(s, u.side, u.keys, u.helm === null ? t : Math.min(t, u.helm.t0));
  }

  /** On the way: round the ring for who comes from another side of it. */
  private between(s: Story, side: Side, a: Pose, b: Pose, q: number, from: Spot, to: Spot): Pose {
    let x = mix(a.x, b.x, q);
    let y = mix(a.y, b.y, q);
    if (s.node !== null && ((from.at === 'road' && to.at === 'slot') || (from.at === 'gather' && to.at === 'road'))) {
      const a0 = Math.atan2(a.y, a.x);
      let a1 = Math.atan2(b.y, b.x);
      while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
      while (a1 - a0 < -Math.PI) a1 += 2 * Math.PI;
      if (Math.abs(a1 - a0) > 0.6) {
        const r = Math.max(mix(Math.hypot(a.x, a.y), Math.hypot(b.x, b.y), q), this.ringOf(s) + 18);
        x = Math.cos(mix(a0, a1, q)) * r;
        y = Math.sin(mix(a0, a1, q)) * r;
      }
    }
    void side;
    return { x, y, s: mix(a.s, b.s, q), face: mix(a.face, b.face, clamp(q * 2.5)) };
  }

  // --- Drawing ----------------------------------------------------------------------------------------

  private sprite(pool: 'helmets' | 'marks', spec: BakeSpec): BakedSprite {
    const p = this.pools[pool];
    let sprite = p.list[p.used];
    if (sprite === undefined) {
      sprite = this[pool].addChild(this.cache.sprite());
      p.list.push(sprite);
    }
    p.used++;
    sprite.set(spec);
    sprite.visible = true;
    sprite.rotation = 0;
    sprite.alpha = 1;
    return sprite;
  }

  update(zoom: number, resolution: number, reduced: boolean): void {
    this.zoom = zoom;
    this.resolution = resolution;
    const key = `${look.variant}:${look.piece}:${String(zoom)}:${look.stories.map((s) => s.key).join()}`;
    if (key !== this.key) {
      this.fields.clear();
      this.outs.clear();
      this.key = key;
    }
    this.layer.scale.set(1 / zoom);
    this.under.clear();
    this.lines.clear();
    this.pools.helmets.used = 0;
    this.pools.marks.used = 0;
    const t = look.tick;
    const now = onNow();
    this.raise();
    look.axes.clear();
    for (const s of now) if (s.node !== null && t < s.calm) look.axes.set(s.node, this.field(s, s.epochs.length - 1).axis);
    for (const token of this.tokens.values()) token.view.visible = false;
    for (const s of now) this.story(s, reduced ? still(s, t) : t, reduced);
    const live = new Set(now.flatMap((s) => s.helms));
    for (const [helm, token] of this.tokens) {
      if (live.has(helm)) continue;
      token.view.destroy({ children: true });
      this.tokens.delete(helm);
    }
    this.kit.advance(look.ms);
    for (const p of Object.values(this.pools)) p.list.forEach((sprite, i) => { if (i >= p.used) sprite.visible = false; });
    this.sprites = this.pools.helmets.used + this.pools.marks.used + 3 * [...this.tokens.values()].filter((x) => x.view.visible).length;
    // Who stands lower on the screen stands in front.
    this.helmets.children.sort((a, b) => a.y - b.y);
  }

  private helmet(side: Side, on: number, pose: Pose, o: Pt, alpha = 1, dy = 0): void {
    const enemy = side === 1;
    const { face } = pose;
    const put = (state: 'charged' | 'empty', a: number): void => {
      const sprite = this.sprite('helmets', helmetChipSpec(state, enemy, this.colors[side]));
      sprite.position.set(o.x + pose.x, o.y + pose.y + dy);
      sprite.scale.set((Math.abs(face) < 0.12 ? 0.12 * Math.sign(face || 1) : face) * pose.s, pose.s);
      sprite.alpha = a;
    };
    if (on < 1) put('empty', alpha);
    if (on > 0) put('charged', alpha * on);
  }

  private chevron(dir: 'up' | 'down', n: number, pose: Pose, o: Pt, alpha = 1, dy = 0): void {
    const sprite = this.sprite('marks', chevronBadgeSpec(dir, n, CHEVRON));
    sprite.position.set(o.x + pose.x, o.y + pose.y - (12.5 + (Math.min(3, n) - 1) * 2) * pose.s + dy);
    sprite.scale.set(pose.s);
    sprite.alpha = alpha;
  }

  /**
   * The disc of a city with its defenders on it goes dark, as under any helmet in the client, so that
   * blue does not stand on blue; a rim keeps the colour of its owner.
   */
  private floor(s: Story, t: number, o: Pt): void {
    if (s.node === null) return;
    const ring = this.ringOf(s);
    let q = 0;
    for (const u of s.units) {
      if (t < u.born || (u.fell !== null && t > u.fell) || (u.helm !== null && t > u.helm.t0)) continue;
      const p = this.poseOf(s, u, t);
      q = Math.max(q, clamp((ring - Math.hypot(p.x, p.y)) / (ring * 0.35)));
    }
    for (const h of s.helms) {
      if (t < h.t0 || t >= h.gone) continue;
      const p = this.track(s, h.side, h.keys, t, h.units);
      q = Math.max(q, clamp((ring - Math.hypot(p.x, p.y)) / (ring * 0.35)));
    }
    if (q <= 0) return;
    const z = this.zoom;
    const r = this.radiusOf(s.node) * z;
    const owner = look.nodes[s.node]?.owner ?? null;
    this.under.circle(o.x, o.y, r).fill({ color: DARK_PLATE, alpha: q });
    this.under.circle(o.x, o.y, r).stroke({ width: this.hair(1.2), color: INK, alpha: q });
    if (owner !== null) this.under.circle(o.x, o.y, r - 3).stroke({ width: 3, color: this.colors[owner], alpha: q });
  }

  /** The roads the attackers came by, each with the tick the first of them was there. */
  private roads(s: Story): Map<number, number> {
    const out = new Map<number, number>();
    if (s.road !== null) out.set(s.road, s.start);
    for (const u of s.units) {
      if (u.side !== this.outer(s)) continue;
      const spot = u.keys[0]?.spot;
      if (spot?.at === 'road') out.set(spot.road.edge, Math.min(out.get(spot.road.edge) ?? Infinity, u.born));
    }
    return out;
  }

  /**
   * The sign of the attack at the city: the arc of a planned attack (`RIBBON_ENGRAVED.attack`), now in
   * the colour of who attacks, at every road they came by. It tells a fight for a city from one on a road.
   */
  private siege(s: Story, t: number, o: Pt): void {
    if (s.node === null) return;
    const A = RIBBON_ENGRAVED.attack;
    const M = RIBBON_ENGRAVED.march;
    const z = this.zoom;
    const r = this.ringOf(s) + FINE_RING.r2 * z;
    const g = this.under;
    const color = this.colors[this.outer(s)];
    const ends = s.endTick === null ? 1 : 1 - clamp((t - s.endTick - 9) / 4);
    const node = this.map.nodes[s.node];
    const vp = node !== undefined && node.vp > 0 && node.kind !== 'province' ? vpBadgeAt(this.radiusOf(s.node)) : null;
    const free = (p: Pt): boolean => vp === null || Math.abs(p.x - o.x - vp.x * z) + Math.abs(p.y - o.y - vp.y * z) > 15 * z;
    for (const [edge, since] of this.roads(s)) {
      const alpha = Math.min(ends, clamp((t - since) / 3));
      const e = this.map.edges[edge];
      const far = this.map.nodes[e?.a === s.node ? e.b : (e?.a ?? s.node)];
      if (alpha <= 0 || far === undefined) continue;
      const a = Math.atan2(far.y * z - o.y, far.x * z - o.x);
      const at = (angle: number, d: number): Pt => ({ x: o.x + Math.cos(angle) * d, y: o.y + Math.sin(angle) * d });
      // The arc gives way to the VP lozenge: it slides round the ring until all of it is free.
      const half = A.span * 0.8;
      const clear = (mid: number): boolean => Array.from({ length: 13 }, (_, i) => mid - half + (half * i) / 6).every((e) => free(at(e, r)));
      let mid = a;
      for (let i = 1; !clear(mid) && i < 60; i++) mid = a + (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * 0.05;
      const first = mid - half;
      const last = mid + half;
      const tip = clamp(a, first + 0.3, last - 0.3);
      const c = Math.cos(tip);
      const n = Math.sin(tip);
      const draw = (wide: number, tint: number): void => {
        const from = at(first, r);
        g.moveTo(from.x, from.y).arc(o.x, o.y, r, first, last);
        for (const e of [first, last]) {
          const p = at(e, r - A.tick * z);
          const q = at(e, r + A.tick * z);
          g.moveTo(p.x, p.y).lineTo(q.x, q.y);
        }
        g.stroke({ width: this.hair((A.width + wide) * z), color: tint, alpha, cap: 'butt' });
      };
      draw(FINE_RING.casing, CASING);
      draw(0, color);
      const d = r + 1.5 * z;
      const x = o.x + c * d;
      const y = o.y + n * d;
      const k = 1.25 * z;
      const point = [
        [-M.tip, 0],
        [M.back, -M.side],
        [M.notch, 0],
        [M.back, M.side],
      ].flatMap(([f, w]) => [x + (c * (f as number) - n * (w as number)) * k, y + (n * (f as number) + c * (w as number)) * k]);
      g.poly(point).stroke({ width: M.casing * z, color: CASING, alpha, join: 'round' }).fill({ color, alpha });
    }
  }

  /** Where every unit stands at the render tick, css px of the map (the checks of the page's scripts). */
  poses(): { story: string; side: Side; x: number; y: number; s: number; up: number; on: boolean; home: number[] }[] {
    const t = look.tick;
    return onNow().flatMap((s) => {
      const o = this.origin(s);
      const home = [...this.homes(s)];
      return s.units
        .filter((u) => t >= u.born && (u.helm === null || t < u.helm.t0) && (u.fell === null || t < u.fell))
        .map((u) => {
          const p = this.poseOf(s, u, t);
          return { story: s.key, side: u.side, x: o.x + p.x, y: o.y + p.y, s: p.s, up: at(u.up, t)?.n ?? 0, on: at(u.charge, t)?.on === true, home };
        });
    });
  }

  private story(s: Story, t: number, reduced: boolean): void {
    const o = this.origin(s);
    if (t < s.calm) {
      this.siege(s, t, o);
      this.floor(s, t, o);
    }
    for (const u of s.units) {
      if (t < u.born) continue;
      const pose = this.poseOf(s, u, t);
      const falls = u.fell === null ? -1 : (t - u.fell) / BEAT.fall;
      if (falls >= 1) continue;
      const change = at(u.charge, t);
      // The charge is gone in a tenth of a second: the helmet goes out while the shot is still at it.
      const on = change === undefined ? 1 : change.by === 'start' ? Number(change.on) : change.on ? 1 : 1 - clamp((t - change.t) / 1);
      if (falls >= 0) {
        this.fall(u, on, pose, falls, o);
        continue;
      }
      if (u.helm !== null && t >= u.helm.t0) {
        this.closing(s, u, u.helm, on, pose, t, o);
        continue;
      }
      this.helmet(u.side, on, pose, o);
      const up = at(u.up, t)?.n ?? 0;
      const down = at(u.down, t)?.n ?? 0;
      if (up > 0) this.chevron('up', up, pose, o, clamp((t - u.born - 3) / 3));
      if (down > 0) this.chevron('down', down, pose, o, clamp((t - u.born - 3) / 3));
    }
    for (const h of s.helms) this.big(s, h, t, o);
    if (!reduced) for (const fx of s.fx) this.effect(s, fx, t, o);
    else for (const fx of s.fx) if (fx.kind === 'verdict' || fx.kind === 'owe') this.effect(s, fx, t, o);
  }

  /** Hit: it breaks up and is gone, nothing of it stays that could be taken for a spent one (`../fallen` swaps this). */
  protected fall(u: Unit, on: number, pose: Pose, falls: number, o: Pt): void {
    const q = easeOutQuad(falls);
    this.helmet(u.side, on, { ...pose, s: pose.s * (1 - 0.35 * q) }, o, (1 - q) ** 1.5, 3 * q);
  }

  /** The fight is decided: the unit runs under the helmet of its group and is one with it. */
  private closing(s: Story, u: Unit, h: Helm, on: number, from: Pose, t: number, o: Pt): void {
    const q = clamp((t - h.t0) / (h.t1 - h.t0));
    if (q >= 1) return;
    const to = this.track(s, h.side, h.keys.slice(0, 1), t, h.units);
    const e = easeTravel(q);
    this.helmet(u.side, on, { x: mix(from.x, to.x, e), y: mix(from.y, to.y, e), s: from.s, face: from.face }, o, 1 - clamp((q - 0.72) / 0.28));
  }

  /** The survivors under one helmet with its number: the client's own piece, at the size it has there. */
  private big(s: Story, h: Helm, t: number, o: Pt): void {
    if (t < h.t0 || t >= h.gone) return;
    const rise = clamp((t - (h.t1 - 2.4)) / 2.4);
    if (rise <= 0) return;
    let token = this.tokens.get(h);
    if (token === undefined) {
      token = new Token(this.kit, 2 * this.resolution);
      token.setLabel(true);
      this.tokens.set(h, token);
      this.crowd.addChild(token.view);
    }
    const n = at(h.counts, t) ?? h.counts[0];
    token.set({ owner: h.side, counts: { units: n?.units ?? 0, charged: n?.charged ?? 0 } });
    const p = this.track(s, h.side, h.keys, t, h.units);
    // In a city the client's helmet is a little smaller: it has to stay inside the capacity ring.
    let fit = 1;
    if (s.node !== null) {
      const width = token.width;
      const small = helmetFit(h.side === 0 ? 'own' : 'enemy', width * 0.92, fitReach(this.radiusOf(s.node))) / width;
      fit = mix(small, 1, clamp(Math.hypot(p.x, p.y) / Math.max(1, this.ringOf(s))));
    }
    const leaves = h.lost ? 1 - clamp((t - (h.gone - 3)) / 3) : 1;
    token.view.visible = true;
    token.view.position.set(o.x + p.x, o.y + p.y);
    token.view.alpha = Math.min(1, rise * 1.6) * leaves;
    token.view.scale.set(symbolScale(token.side, this.zoom) * this.zoom * fit * (0.6 + 0.4 * easeSettle(rise)));
  }

  private hair(w: number): number {
    return Math.max(w, 1 / this.resolution);
  }

  private effect(s: Story, fx: Fx, t: number, o: Pt): void {
    const age = t - fx.t0;
    if (age < 0) return;
    const k = this.field(s, 0).k;
    // A shot leaves and lands at the front of the helmet; a bonus shot leaves from its chevron.
    const lift = (p: Pose, bonus: boolean): Pt =>
      bonus ? { x: o.x + p.x, y: o.y + p.y - 13 * p.s } : { x: o.x + p.x + p.face * 8 * p.s, y: o.y + p.y - 2 * p.s };
    switch (fx.kind) {
      case 'meet': {
        const [a, b] = fx.from;
        const pa = lift(this.poseOf(s, a, fx.t0), fx.bonus[0]);
        const pb = lift(this.poseOf(s, b, fx.t0), fx.bonus[1]);
        fx.from.forEach((u, i) => {
          if (fx.bonus[i] === true && age < 2) this.chevron('up', 1, this.poseOf(s, u, fx.t0), o, 1 - age / 2, -5 * age * k);
        });
        if (age < BEAT.meet) {
          const q = easeOutQuad(age / BEAT.meet) * 0.5;
          this.shot(a.side, pa, pb, q, fx.bonus[0], age, k);
          this.shot(b.side, pb, pa, q, fx.bonus[1], age, k);
        } else if (age < BEAT.meet + 6) {
          const top = archPoint(pa, pb, 0.5, k * 0.8);
          this.glance(top, (age - BEAT.meet) / 6, a.side, k, Math.atan2(pb.y - pa.y, pb.x - pa.x));
        }
        return;
      }
      case 'hit': {
        const from = lift(this.poseOf(s, fx.from, fx.t0), fx.bonus);
        if (fx.bonus && age < 2) this.chevron('up', 1, this.poseOf(s, fx.from, fx.t0), o, 1 - age / 2, -5 * age * k);
        const p = this.poseOf(s, fx.to, fx.t0 + Math.min(age, BEAT.hit));
        const to = { x: o.x + p.x, y: o.y + p.y - 2 * k };
        if (age < BEAT.hit) this.shot(fx.from.side, from, to, easeInOut(age / BEAT.hit), fx.bonus, age, k);
        else if (age < BEAT.hit + 6) this.burst(to, (age - BEAT.hit) / 6, fx.from.side, k);
        return;
      }
      case 'burn': {
        if (age > BEAT.burn + 1) return;
        const p = this.poseOf(s, fx.unit, Math.min(t, fx.t0 + BEAT.burn - 0.01));
        this.burn(p, o, age / (BEAT.burn + 1), fx.unit.side, k, this.wayOut(s, fx.unit, p, fx.t0, k));
        return;
      }
      case 'pay': {
        if (age > BEAT.pay + 4) return;
        this.pay(o, age / BEAT.pay, fx.helm.side, k, this.ringOf(s));
        return;
      }
      case 'owe': {
        if (age > 9) return;
        this.owe(o, age / 9, k);
        return;
      }
      case 'verdict':
        this.verdict(o, fx.result, age, k, this.ringOf(s));
    }
  }

  private lozenge(g: Graphics, x: number, y: number, h: number): Graphics {
    return g.poly([x, y - h, x + h, y, x, y + h, x - h, y]);
  }

  private shot(side: Side, from: Pt, to: Pt, q: number, bonus: boolean, age: number, k: number): void {
    const g = this.lines;
    const color = this.colors[side];
    const scale = k * 0.8;
    const pts = etchPoints(from, to, q, scale);
    const head = pts[pts.length - 1];
    if (head === undefined) return;
    g.poly(pts.flatMap((p) => [p.x, p.y]), false).stroke({ width: 4 * k, color: CASING, alpha: 0.9, cap: 'round', join: 'round' });
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i] as Pt;
      const b = pts[i + 1] as Pt;
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: this.hair(1.9 * k), color, alpha: (i + 1) / pts.length, cap: 'round' });
    }
    if (bonus) {
      const angles = octaAngles(age / 20);
      for (const [part, angle] of [['outer', angles.outer], ['inner', angles.inner]] as const) {
        const sprite = this.sprite('marks', octagramSpec(part, side === 1, color));
        sprite.position.set(head.x, head.y);
        sprite.rotation = angle;
        sprite.scale.set(((9.5 * k) / OCTA_LOOK.inner) * Math.min(1, 0.6 + q * 2));
      }
      return;
    }
    const d = headDirection(pts);
    const h = 5.2 * k;
    const w = 3.4 * k;
    g.poly([head.x + d.x * h, head.y + d.y * h, head.x + d.y * w, head.y - d.x * w, head.x - d.x * h, head.y - d.y * h, head.x - d.y * w, head.y + d.x * w])
      .stroke({ width: 3 * k, color: CASING, join: 'round' })
      .fill(color)
      .stroke({ width: this.hair(1), color: INK, join: 'round' });
  }

  /** The two shots cancel: both curl away and go out, ink ticks round the spot. */
  private glance(at: Pt, q: number, first: Side, k: number, angle: number): void {
    const g = this.lines;
    const alpha = 1 - easeOutQuad(q);
    const e = easeOut(q);
    for (const [way, side] of [[-1, first], [1, (1 - first) as Side]] as const) {
      const r = 6 * k;
      const c = { x: at.x, y: at.y + way * r };
      const sweep = Math.PI * 1.2 * e;
      const a0 = -way * (Math.PI / 2);
      const start = { x: c.x + r * Math.cos(a0), y: c.y + r * Math.sin(a0) };
      g.moveTo(start.x, start.y).arc(c.x, c.y, r, a0, a0 + sweep * (Math.cos(angle) >= 0 ? -1 : 1), Math.cos(angle) >= 0).stroke({ width: 3.6 * k, color: CASING, alpha, cap: 'round' });
      g.moveTo(start.x, start.y).arc(c.x, c.y, r, a0, a0 + sweep * (Math.cos(angle) >= 0 ? -1 : 1), Math.cos(angle) >= 0).stroke({ width: this.hair(1.7 * k), color: this.colors[side], alpha, cap: 'round' });
    }
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4 + Math.PI / 8;
      const r0 = (3.5 + 6 * e) * k;
      const r1 = r0 + 4.5 * k * (1 - 0.4 * q);
      g.moveTo(at.x + Math.cos(a) * r0, at.y + Math.sin(a) * r0).lineTo(at.x + Math.cos(a) * r1, at.y + Math.sin(a) * r1);
    }
    g.stroke({ width: this.hair(1.3 * k), color: INK, alpha, cap: 'round' });
  }

  private burst(at: Pt, q: number, side: Side, k: number): void {
    const g = this.lines;
    const r = (6 + 13 * easeOut(q)) * k;
    const alpha = 1 - q;
    for (const [color, width, off] of [[CASING, 3.4, 0], [INK, 1.4, 0], [this.colors[side], 1.4, 1]] as const) {
      for (let j = 0; j < 12; j++) {
        if (width < 2 && j % 2 !== off) continue;
        const a = (j / 12) * Math.PI * 2;
        g.moveTo(at.x + Math.cos(a) * r * 0.62, at.y + Math.sin(a) * r * 0.62).lineTo(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r);
      }
      g.stroke({ width: this.hair(width * k), color, alpha: color === CASING ? alpha * 0.8 : alpha, cap: 'round' });
    }
  }

  /**
   * The way the charge taken by the plains leaves its helmet, radians from straight down: the smallest turn
   * that keeps it off names, buildings under way (the hammer stands over its name), cities and other units.
   */
  private wayOut(s: Story, unit: Unit, from: Pose, t: number, k: number): number {
    const key = `${s.key}:${String(unit.id)}`;
    const known = this.outs.get(key);
    if (known !== undefined) return known;
    const o = this.origin(s);
    const z = this.zoom;
    const units = s.units.filter((u) => u !== unit && t >= u.born && (u.fell === null || t < u.fell)).map((u) => this.poseOf(s, u, t));
    const cost = (turn: number): number => {
      let sum = Math.abs(turn);
      for (const d of [16, 22, 29]) {
        const x = from.x - Math.sin(turn) * d * k;
        const y = from.y + Math.cos(turn) * d * k;
        for (const u of units) if (Math.hypot(u.x - x, u.y - y) < 17 * k) sum += 4;
        for (const b of look.names.values()) if (o.x + x > b.x0 - 8 && o.x + x < b.x1 + 8 && o.y + y > b.y0 - 46 * Math.max(0.8, z) && o.y + y < b.y1 + 8) sum += 6;
        for (const n of this.map.nodes) if (Math.hypot(n.x * z - o.x - x, n.y * z - o.y - y) < ringRadius(this.radiusOf(n.id)) * z + 9 * k) sum += 4;
      }
      return sum;
    };
    const best = Array.from({ length: 13 }, (_, i) => ((i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * Math.PI) / 9).reduce((a, b) => (cost(b) < cost(a) - 1e-6 ? b : a));
    this.outs.set(key, best);
    return best;
  }

  /** The plains take a charge: the red chevron goes down through its helmet and drives the charge out. */
  private burn(pose: Pose, o: Pt, q: number, side: Side, k: number, way: number): void {
    const g = this.lines;
    const e = easeInOut(clamp(q / 0.7));
    const x = o.x + pose.x;
    const y = o.y + pose.y;
    const alpha = 1 - clamp((q - 0.74) / 0.26);
    // The chevron comes from its place over the helmet to the middle of it, then follows the charge.
    const drop = -12.5 + 34 * e;
    const out = Math.max(0, drop);
    const cx = x - Math.sin(way) * out * k;
    if (q > 0.24) {
      const d = (Math.max(2, drop + 1) + 7) * k;
      const gx = x - Math.sin(way) * d;
      const gy = y + Math.cos(way) * d;
      const h = 5.6 * k;
      this.lozenge(g, gx, gy, h + 2 * k).fill({ color: CASING, alpha });
      this.lozenge(g, gx, gy, h).fill({ color: this.colors[side], alpha }).stroke({ width: this.hair(1), color: INK, alpha });
    }
    const cy = drop < 0 ? drop * k : Math.cos(way) * out * k;
    this.chevron('down', 1, { ...pose, s: pose.s * (1 + 0.25 * Math.sin(Math.PI * clamp(q / 0.7))) }, { x: cx - pose.x, y: y - pose.y + 12.5 * k + cy }, alpha);
  }

  /** The charge of a capture: it rises out of the helmet in the city, breaks, and its edge runs to the ring. */
  private pay(o: Pt, q: number, side: Side, k: number, ring: number): void {
    const g = this.lines;
    const top = o.y - 25 * k;
    if (q < 0.5) {
      const e = easeOut(q / 0.5);
      const y = mix(o.y - 4 * k, top, e);
      const h = 7 * k;
      this.lozenge(g, o.x, y, h + 2.2 * k).fill(CASING);
      this.lozenge(g, o.x, y, h).fill(this.colors[side]).stroke({ width: this.hair(1.1), color: INK });
      return;
    }
    const e = clamp((q - 0.5) / 0.9);
    const y = mix(top, o.y, clamp(e * 2.4));
    for (const [color, w] of [[CASING, 4], [INK, 1.6]] as const) {
      this.lozenge(g, o.x, y, 8 * k + (ring * 1.05 - 8 * k) * easeSettle(e)).stroke({ width: this.hair(w), color, alpha: 1 - e, join: 'miter' });
    }
  }

  /** No charge to pay with: over the helmet the place of the charge stays empty, and is asked for twice. */
  private owe(o: Pt, q: number, k: number): void {
    const g = this.lines;
    const y = o.y - 25 * k;
    const alpha = Math.min(1, q * 8, (1 - q) * 5);
    const h = 8 * k * (1 + 0.16 * Math.max(0, Math.sin(q * Math.PI * 4)));
    this.lozenge(g, o.x, y, h + 3 * k).fill({ color: CASING, alpha });
    this.lozenge(g, o.x, y, h).fill({ color: DARK_PLATE, alpha }).stroke({ width: this.hair(1.6), color: WARN, alpha });
    g.moveTo(o.x - h * 0.42, y + h * 0.42).lineTo(o.x + h * 0.42, y - h * 0.42).stroke({ width: this.hair(1.8), color: WARN, alpha, cap: 'round' });
  }

  private verdict(o: Pt, result: string, age: number, k: number, ring: number): void {
    if (result !== 'held' && result !== 'bounced') return;
    // The city holds: its ring closes once in ink.
    const q = age / 12;
    if (q >= 1 || ring === 0) return;
    const g = this.under;
    const r = ring + 7 * k - 5 * k * easeSettle(q);
    g.circle(o.x, o.y, r).stroke({ width: 4.4, color: CASING, alpha: 0.8 * (1 - q) });
    g.circle(o.x, o.y, r).stroke({ width: 1.8, color: INK, alpha: 1 - q });
  }
}

/** Without motion the picture holds the state a round has left, and changes once a round. */
export function still(s: Story, t: number): number {
  const from = [s.start + BEAT.open, ...s.rounds.map((r) => r + 10)].filter((x) => x <= t);
  const last = from[from.length - 1];
  if (last === undefined) return t;
  // The end: under one helmet, in the city or on the way back, without the ways between.
  const h = s.helms[0];
  if (h === undefined || t < h.t1) return last + 0.5;
  return [h.t1, ...h.keys.slice(1).map((k) => k.t1), s.flip ?? h.t1].filter((x) => x <= t).at(-1) ?? h.t1;
}
