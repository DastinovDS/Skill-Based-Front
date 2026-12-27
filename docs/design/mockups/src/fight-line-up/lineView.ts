/**
 * Draws the line-ups: one small helmet of the client per unit, its chevrons, the shots between them.
 * Helmets, chevrons and the heads of bonus shots are the client's own baked sprites; one `Graphics`
 * carries the lines of the shots.
 */
import { Container, Graphics } from 'pixi.js';
import type { MapFile } from '@client/protocol.gen.ts';
import type { BakedSprite, BakeSpec, SpriteCache } from '@client/render/bake.ts';
import { chevronBadgeSpec, helmetChipSpec, octagramSpec, OCTA_LOOK } from '@client/render/bakedShapes.ts';
import { ringRadius, vpBadgeAt } from '@client/render/cityLayout.ts';
import { edgeEnds, fightPoint, roadPosition } from '@client/render/layout.ts';
import { archPoint, easeInOut, easeOut, easeOutQuad, etchPoints, headDirection, octaAngles } from '@client/render/parryLayout.ts';
import { CASING, DARK_PLATE, FINE_RING, INK, RIBBON_ENGRAVED, WARN } from '@client/render/style.ts';
import { easeEngrave, easeSettle, easeTravel } from '@client/theme/tokens.ts';
import { footprint, standAt, type Field, type Pt, type Stand } from './ground.ts';
import { look, onNow, type Box } from './look.ts';
import { at, BEAT, type Fx, type Side, type Spot, type Story, type Unit } from './story.ts';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;

interface Pose extends Stand {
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
  private readonly pools: Record<'helmets' | 'marks', { list: BakedSprite[]; used: number }> = {
    helmets: { list: [], used: 0 },
    marks: { list: [], used: 0 },
  };
  private readonly fields = new Map<string, Field>();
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
    this.layer.addChild(this.under, this.helmets, this.lines, this.marks);
    parent.addChild(this.layer);
  }

  destroy(): void {
    this.layer.destroy({ children: true });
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
   * Finds the ground of a line-up: along the road the attack came by, turned by at most 40 degrees and
   * moved out a little (on a road: along it) where it would lie over a name, a lozenge, another city or
   * another line-up. Found
   * once per contact and per arrival of a group, so nothing drifts while the fight goes on.
   */
  field(s: Story, epoch: number): Field {
    const key = `${s.key}:${String(epoch)}`;
    const known = this.fields.get(key);
    if (known !== undefined) return known;
    const e = s.epochs[epoch] ?? s.epochs[0];
    const outer = this.outer(s);
    const inner = (1 - outer) as Side;
    const heading = this.heading(s);
    const base: Field = {
      variant: look.variant === 'T0' ? 'A' : look.variant,
      axis: heading,
      ring: this.ringOf(s),
      k: clamp(1.08 * Math.sqrt(this.zoom), 0.95, 1.4),
      push: 0,
      depth: [e?.rows[inner] ?? 1, e?.rows[outer] ?? 1],
      width: [e?.width[inner] ?? 1, e?.width[outer] ?? 1],
      marks: [this.marked(s, inner, e?.t ?? 0), this.marked(s, outer, e?.t ?? 0)],
    };
    const o = this.origin(s);
    const blocks = this.blocks(s, epoch);
    const cost = (f: Field): number => {
      let sum = 0;
      for (const p of footprint(f)) {
        const x = p.x + o.x;
        const y = p.y + o.y;
        for (const b of blocks) {
          const dx = Math.min(x + p.half, b.x1) - Math.max(x - p.half, b.x0);
          const dy = Math.min(y + p.half * 0.8, b.y1) - Math.max(y - p.half * 1.3, b.y0);
          if (dx > 0 && dy > 0) sum += dx * dy * b.w;
        }
      }
      return sum;
    };
    let best = base;
    let least = cost(base);
    const before = this.fields.get(`${s.key}:${String(epoch - 1)}`);
    if (s.node !== null) {
      // A column stays on its road: turned away from it, it would no longer say where it came from.
      const turn = base.variant === 'C' ? 3 : 8;
      for (let d = -turn; d <= turn; d++) {
        for (let out = 0; out <= 4; out++) {
          const f = { ...base, axis: heading + (d * 5 * Math.PI) / 180, push: out * 7 * base.k };
          const c = cost(f) + d * d * 6 + out * 32 + (before === undefined ? 0 : Math.abs(f.axis - before.axis) * 260);
          if (c < least - 0.5) {
            least = c;
            best = f;
          }
        }
      }
    }
    if (s.node === null) {
      // Only away from the nearer end: the other way the line-up would cross the city there.
      const way = s.point !== null && s.point > 1000 ? -1 : 1;
      for (let on = 1; on <= 10; on++) {
        const f = { ...base, push: way * on * 7 * base.k };
        const c = cost(f) + on * 14 + (before === undefined ? 0 : Math.abs(f.push - before.push) * 8);
        if (c < least - 0.5) {
          least = c;
          best = f;
        }
      }
    }
    this.fields.set(key, best);
    return best;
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
        round((n.x + v.x) * z, (n.y + v.y) * z, 8 * z, 2);
      }
      if (n.id !== s.node) round(n.x * z, n.y * z, ringRadius(r) * z * 0.9, 2);
    }
    for (const p of look.threats) round(p.x * z, p.y * z, 6, 1.4);
    // The line-ups that stand already.
    const t = s.epochs[epoch]?.t ?? s.start;
    for (const other of look.stories) {
      if (other === s || other.start > t || other.over < t || (other.start === t && other.key > s.key)) continue;
      const o = this.origin(other);
      const n = other.epochs.filter((e) => e.t <= t).length - 1;
      for (const p of footprint(this.field(other, Math.max(0, n))))
        out.push({ x0: o.x + p.x - p.half, y0: o.y + p.y - p.half, x1: o.x + p.x + p.half, y1: o.y + p.y + p.half, w: 2.4 });
    }
    return out;
  }

  // --- Poses ------------------------------------------------------------------------------------------

  private roadPoint(s: Story, edge: number, pos: number, owner: Side, out: boolean): Pt {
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
    if (s.node === null || d >= ring + 16) return p;
    const far = e.a === s.node ? ends.b : ends.a;
    const a = Math.atan2(far.y * this.zoom - o.y, far.x * this.zoom - o.x);
    return { x: Math.cos(a) * (ring + 16), y: Math.sin(a) * (ring + 16) };
  }

  /** Which way a side looks: at the enemy; with the enemy straight above or below, its usual way. */
  private faceOf(s: Story, side: Side, f: Field): number {
    const c = Math.cos(f.axis) * (this.outer(s) === side ? -1 : 1);
    if (Math.abs(c) < 0.26) return side === 0 ? 1 : -1;
    return Math.sign(c);
  }

  private spotAt(s: Story, u: Unit, spot: Spot, t: number): Pose {
    const last = s.epochs.length - 1;
    const f = this.field(s, spot.at === 'slot' ? spot.epoch : Math.max(0, last));
    const face = this.faceOf(s, u.side, f);
    switch (spot.at) {
      case 'slot':
        return { ...standAt(f, this.outer(s) === u.side, spot.slot), face };
      case 'yard': {
        const n = spot.n;
        const r = n === 1 ? 0 : Math.min(this.ringOf(s) * 0.5, 14 * f.k);
        const a = f.axis + Math.PI + (spot.i / n) * Math.PI * 2;
        return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.8, s: f.k, face };
      }
      case 'centre':
        return { x: 0, y: 0, s: f.k * 0.9, face: u.side === 0 ? 1 : -1 };
      case 'road': {
        const i = Math.floor(t);
        const live = spot.track === undefined ? spot.road : (spot.track[clamp(i, 0, spot.track.length - 1)] ?? spot.road);
        const next = spot.track?.[i + 1];
        const pos = next === null || next === undefined || next.edge !== live.edge ? live.pos : mix(live.pos, next.pos, t - i);
        const leaves = spot.track !== undefined;
        return { ...this.roadPoint(s, live.edge, pos, u.side, leaves), s: f.k * 0.9, face: leaves && s.node !== null ? -face : face };
      }
    }
  }

  poseOf(s: Story, u: Unit, t: number): Pose {
    let prev = u.keys[0]?.spot ?? { at: 'centre' as const };
    let pose = this.spotAt(s, u, prev, t);
    for (const key of u.keys.slice(1)) {
      if (key.t0 > t) break;
      const to = this.spotAt(s, u, key.spot, t);
      const raw = clamp((t - key.t0) / Math.max(0.01, key.t1 - key.t0));
      const q = key.spot.at === 'slot' && prev.at === 'slot' ? easeEngrave(raw) : easeTravel(raw);
      pose = this.between(s, u, pose, to, q, prev, key.spot);
      prev = key.spot;
    }
    return pose;
  }

  /** On the way: round the ring for who came from another side of it, round the file in a column. */
  private between(s: Story, u: Unit, a: Pose, b: Pose, q: number, from: Spot, to: Spot): Pose {
    let x = mix(a.x, b.x, q);
    let y = mix(a.y, b.y, q);
    const outer = this.outer(s) === u.side;
    const f = this.field(s, Math.max(0, s.epochs.length - 1));
    if (s.node !== null && outer && ((from.at === 'road' && to.at === 'slot') || (from.at === 'slot' && to.at === 'road'))) {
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
    if (f.variant === 'C' && from.at === 'slot' && to.at === 'slot' && to.slot.row > from.slot.row && from.epoch === to.epoch) {
      const side = to.slot.x < 0 ? -1 : 1;
      const bow = Math.sin(Math.PI * q) * 19 * f.k * side * Math.min(1, to.slot.row - from.slot.row);
      x += -Math.sin(f.axis) * bow;
      y += Math.cos(f.axis) * bow;
    }
    if ((f.variant === 'A' || f.variant === 'B') && from.at === 'slot' && to.at === 'slot' && from.epoch === to.epoch && to.slot.row !== from.slot.row) {
      // Who steps back passes beside the one who comes forward in the same file.
      const bow = Math.sin(Math.PI * q) * f.k * (to.slot.row > from.slot.row ? 9 : -8);
      x += -Math.sin(f.axis) * bow;
      y += Math.cos(f.axis) * bow;
    }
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
    const key = `${look.variant}:${String(zoom)}:${look.stories.map((s) => s.key).join()}`;
    if (key !== this.key) {
      this.fields.clear();
      this.key = key;
    }
    this.layer.scale.set(1 / zoom);
    this.under.clear();
    this.lines.clear();
    this.pools.helmets.used = 0;
    this.pools.marks.used = 0;
    const t = look.tick;
    const now = onNow();
    for (const s of now) this.story(s, reduced ? still(s, t) : t, reduced);
    for (const p of Object.values(this.pools)) p.list.forEach((sprite, i) => { if (i >= p.used) sprite.visible = false; });
    this.sprites = this.pools.helmets.used + this.pools.marks.used;
    // Who stands lower on the screen stands in front.
    this.helmets.children.sort((a, b) => a.y - b.y);
  }

  private helmet(side: Side, on: number, pose: Pose, o: Pt, alpha = 1, dy = 0): void {
    const enemy = side === 1;
    // The client's chip of the opponent is baked looking right as its own one: it is mirrored there.
    const face = pose.face * (enemy ? 1 : 1);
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
      if (t < u.born || (u.fell !== null && t > u.fell) || (u.gone !== null && t >= u.gone && s.ending === 'unpaid')) continue;
      const p = this.poseOf(s, u, t);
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
  poses(): { story: string; side: Side; x: number; y: number; s: number; up: number }[] {
    const t = look.tick;
    return onNow().flatMap((s) => {
      const o = this.origin(s);
      return s.units
        .filter((u) => t >= u.born && (u.gone === null || t < u.gone) && (u.fell === null || t < u.fell))
        .map((u) => {
          const p = this.poseOf(s, u, t);
          return { story: s.key, side: u.side, x: o.x + p.x, y: o.y + p.y, s: p.s, up: at(u.up, t)?.n ?? 0 };
        });
    });
  }

  private story(s: Story, t: number, reduced: boolean): void {
    const o = this.origin(s);
    this.siege(s, t, o);
    this.floor(s, t, o);
    for (const u of s.units) {
      if (t < u.born) continue;
      if (u.gone !== null && t >= u.gone) continue;
      const at0 = this.poseOf(s, u, t);
      // Closed up, the helmet grows to the size of the client's piece that takes its place.
      const grown = u.gone === null ? 0 : easeSettle((t - (u.gone - 3)) / 3);
      // An empty one lies on top: the piece shows the charges of all.
      const pose = { ...at0, y: at0.y + (grown > 0 && at(u.charge, t)?.on === false ? 0.2 : 0), s: at0.s * (1 + 0.75 * grown) };
      const falls = u.fell === null ? -1 : (t - u.fell) / BEAT.fall;
      if (falls >= 1) continue;
      const change = at(u.charge, t);
      const on = change === undefined ? 1 : change.by === 'start' ? Number(change.on) : change.on ? 1 : 1 - clamp((t - change.t) / 1.6);
      if (falls >= 0) {
        // Hit: it sinks and fades.
        const q = easeOutQuad(falls);
        this.helmet(u.side, 0, { ...pose, s: pose.s * (1 - 0.12 * q) }, o, 1 - q, 13 * q);
        continue;
      }
      this.helmet(u.side, on, pose, o);
      const up = at(u.up, t)?.n ?? 0;
      const down = at(u.down, t)?.n ?? 0;
      if (up > 0) this.chevron('up', up, pose, o, clamp((t - u.born - 3) / 3));
      if (down > 0) this.chevron('down', down, pose, o, clamp((t - u.born - 3) / 3));
    }
    if (!reduced) for (const fx of s.fx) this.effect(s, fx, t, o);
    else for (const fx of s.fx) if (fx.kind === 'verdict' || fx.kind === 'owe') this.effect(s, fx, t, o);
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
        this.burn(p, o, age / (BEAT.burn + 1), fx.unit.side, k);
        return;
      }
      case 'pay': {
        if (age > BEAT.pay + 4) return;
        const p = this.poseOf(s, fx.unit, fx.t0);
        this.pay(o.x + p.x, o.y + p.y, o, age / BEAT.pay, fx.unit.side, k, this.ringOf(s));
        return;
      }
      case 'owe': {
        if (age > 13) return;
        this.owe(o, age / 13, k);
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

  /** The plains take a charge: the red chevron goes down through its helmet and drives the charge out below. */
  private burn(pose: Pose, o: Pt, q: number, side: Side, k: number): void {
    const g = this.lines;
    const e = easeInOut(clamp(q / 0.7));
    const x = o.x + pose.x;
    const y = o.y + pose.y;
    const alpha = 1 - clamp((q - 0.74) / 0.26);
    const drop = -12.5 + 34 * e;
    if (q > 0.24) {
      const cy = y + Math.max(2, drop + 1) * k + 7 * k;
      const h = 5.6 * k;
      this.lozenge(g, x, cy, h + 2 * k).fill({ color: CASING, alpha });
      this.lozenge(g, x, cy, h).fill({ color: this.colors[side], alpha }).stroke({ width: this.hair(1), color: INK, alpha });
    }
    this.chevron('down', 1, { ...pose, s: pose.s * (1 + 0.25 * Math.sin(Math.PI * clamp(q / 0.7))) }, { x: o.x, y: y - pose.y + (12.5 + drop) * k }, alpha);
  }

  /** The charge of a capture: it leaves the helmet and sets into the middle of the city. */
  private pay(x: number, y: number, o: Pt, q: number, side: Side, k: number, ring: number): void {
    const g = this.lines;
    if (q < 0.55) {
      const e = easeTravel(q / 0.55);
      const cx = mix(x, o.x, e);
      const cy = mix(y - 2 * k, o.y, e) - Math.sin(e * Math.PI) * 13 * k;
      const h = 6.6 * k;
      this.lozenge(g, cx, cy, h + 2 * k).fill(CASING);
      this.lozenge(g, cx, cy, h).fill(this.colors[side]).stroke({ width: this.hair(1), color: INK });
      return;
    }
    const e = clamp((q - 0.55) / 0.9);
    for (const [color, w] of [[CASING, 4], [INK, 1.5]] as const) {
      this.lozenge(g, o.x, o.y, (8 + (ring * 0.95 - 8) * easeSettle(e)) * 1).stroke({ width: this.hair(w), color, alpha: 1 - e, join: 'miter' });
    }
  }

  /** No charge to pay with: the place of the charge stays empty, and is asked for twice. */
  private owe(o: Pt, q: number, k: number): void {
    const g = this.marks.parent === null ? this.lines : this.lines;
    const alpha = Math.min(1, q * 8, (1 - q) * 5);
    const h = 8 * k * (1 + 0.16 * Math.max(0, Math.sin(q * Math.PI * 4)));
    this.lozenge(g, o.x, o.y, h + 3 * k).fill({ color: CASING, alpha });
    this.lozenge(g, o.x, o.y, h).fill({ color: DARK_PLATE, alpha }).stroke({ width: this.hair(1.6), color: WARN, alpha });
    g.moveTo(o.x - h * 0.42, o.y + h * 0.42).lineTo(o.x + h * 0.42, o.y - h * 0.42).stroke({ width: this.hair(1.8), color: WARN, alpha, cap: 'round' });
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
function still(s: Story, t: number): number {
  const from = [s.start + BEAT.open, ...s.rounds.map((r) => r + 14)].filter((x) => x <= t);
  const last = from[from.length - 1];
  if (last === undefined) return t;
  return s.endTick !== null && t > s.endTick + 10 ? t : last + 0.5;
}
