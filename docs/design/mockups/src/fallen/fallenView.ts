/**
 * Draws the fallen of the fights: a baked sprite per lost unit, on the ground, under every living piece,
 * name, arrow and sign. A pure function of the render tick; it knows only what the line-ups know.
 */
import { Container } from 'pixi.js';
import type { BakedSprite, SpriteCache } from '@client/render/bake.ts';
import type { MapLayers } from '@client/render/layers.ts';
import { easeSettle, easeTravel } from '@client/theme/tokens.ts';
import { look, LINE_ZOOM, type Box } from '../fight-line-up/look.ts';
import { still, type LineView, type Pose } from '../fight-line-up/lineView.ts';
import type { Pt } from '../fight-line-up/ground.ts';
import type { Side, Story, Unit } from '../fight-line-up/story.ts';
import { dead, TIME } from './dead.ts';
import { rowOf, spotOf, type Row } from './rows.ts';
import { fallenSpec } from './shapes.ts';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;

/** The inside of `LineView` the fallen need: where a unit stood when it was hit. */
export interface Ground {
  origin(s: Story): Pt;
  outer(s: Story): Side;
  poseOf(s: Story, u: Unit, t: number): Pose;
}

/** How far a fallen helmet leans back, radians. Upside down the opponent's cut-out reads as two ears. */
const TILT = 0.85;

/** A steady number from -1 to 1 per unit, so that no two lie the same way. */
const odd = (id: number): number => (((id * 37) % 17) - 8) / 8;

export class FallenView {
  private readonly ground = new Container({ label: 'fallen' });
  private readonly pool: BakedSprite[] = [];
  private readonly rows = new Map<string, Row>();
  private key = '';
  private zoom = 1;

  constructor(
    private readonly layers: MapLayers,
    private readonly cache: SpriteCache,
    private readonly lines: LineView,
    private readonly colors: readonly [number, number],
  ) {
    layers.layer.groups.addChildAt(this.ground, 0);
  }

  destroy(): void {
    this.ground.destroy({ children: true });
  }

  update(zoom: number, reduced: boolean): void {
    const began = performance.now();
    const parent = this.layers.layer.groups;
    if (parent.children[0] !== this.ground) parent.addChildAt(this.ground, 0);
    this.ground.scale.set(1 / zoom);
    const key = `${dead.v}:${String(zoom)}`;
    if (key !== this.key) {
      // The line-ups keep clear of the rows, so they look for their ground again.
      (this.lines as unknown as { fields: Map<string, unknown> }).fields.clear();
      this.rows.clear();
      this.zoom = zoom;
    }
    this.key = key;
    dead.shown = [];
    let used = 0;
    if (dead.v !== 'none') for (const s of dead.stories) used = this.story(s, zoom, reduced, used);
    this.pool.forEach((p, i) => {
      if (i >= used) p.visible = false;
    });
    dead.cost = { sprites: used, ms: performance.now() - began };
  }

  /** The tick the fallen of a fight begin to leave: some seconds after it, or when the place fights again. */
  private leaves(s: Story): number {
    const end = s.endTick === null ? Infinity : s.endTick + TIME.hold;
    const next = dead.stories.find((o) => o !== s && o.start >= (s.endTick ?? Infinity) && (s.node === null ? o.edge === s.edge && o.node === null : o.node === s.node));
    return Math.min(end, next?.start ?? Infinity);
  }

  private story(s: Story, zoom: number, reduced: boolean, used0: number): number {
    let used = used0;
    const t = look.tick;
    if (t < s.start) return used;
    const leave = this.leaves(s);
    const end = s.endTick ?? Infinity;
    const far = zoom < LINE_ZOOM;
    const v = dead.v;
    const span = v === 'B' && leave >= end + TIME.hold ? 90 : TIME.leave;
    const from = v === 'B' && leave >= end + TIME.hold ? end + 5 : leave;
    const out = clamp((t - from) / span);
    if (out >= 1) return used;
    const now = reduced && t < s.over ? still(s, t) : t;
    const lines = this.lines as unknown as Ground;
    const o = lines.origin(s);
    const count: [number, number] = [0, 0];
    const fallen = s.units.filter((u) => u.fell !== null).sort((a, b) => (a.fell as number) - (b.fell as number));
    for (const u of fallen) {
      const n = count[u.side]++;
      const late = v === 'C' || far;
      const since = late ? Math.max(u.fell as number, end + 5) : (u.fell as number);
      const age = now - since;
      if (age < 0) continue;
      const pose = lines.poseOf(s, u, u.fell as number);
      const q = reduced ? 1 : clamp(age / 3.5);
      const outward = lines.outer(s) === u.side ? 1 : -1;
      const axis = this.axisOf(s);
      const face = Math.sign(pose.face) || 1;
      let x = pose.x;
      let y = pose.y;
      let turn = 0;
      let alpha = 1;
      let spec: 'tipped' | 'print' | 'struck' = 'tipped';
      if (v === 'A') {
        const e = easeSettle(q);
        const d = 3 * pose.s * e;
        x += Math.cos(axis) * outward * d;
        y += Math.sin(axis) * outward * d + 3 * e - 5 * Math.sin(Math.PI * q);
        turn = -face * (TILT + 0.16 * odd(u.id)) * e;
      } else if (v === 'B') {
        spec = 'print';
        alpha = reduced ? 1 : easeSettle(q);
      } else if (v === 'C') {
        spec = 'struck';
        alpha = reduced ? 1 : easeSettle(q);
      } else {
        const to = spotOf(this.row(s, u.side) as Row, n);
        const e = reduced ? 1 : easeTravel(clamp(age / 5));
        x = mix(x, to.x, e);
        y = mix(y, to.y, e) - 8 * Math.sin(Math.PI * e);
        turn = -face * TILT * e;
      }
      let sprite = this.pool[used];
      if (sprite === undefined) {
        sprite = this.ground.addChild(this.cache.sprite());
        this.pool.push(sprite);
      }
      used++;
      sprite.set(fallenSpec(spec, u.side === 1, this.colors[u.side]));
      sprite.visible = true;
      sprite.position.set(o.x + x, o.y + y);
      sprite.scale.set(face * pose.s, pose.s);
      sprite.rotation = turn;
      sprite.alpha = alpha * (1 - out);
      dead.shown.push({ story: s.key, side: u.side, x: o.x + x, y: o.y + y, w: 19 * pose.s });
    }
    return used;
  }

  /** The row of a side, placed once, when its first unit falls. */
  private row(s: Story, side: Side): Row | null {
    const key = `${s.key}:${String(side)}`;
    const known = this.rows.get(key);
    if (known !== undefined) return known;
    const first = s.units.filter((u) => u.side === side && u.fell !== null).sort((a, b) => (a.fell as number) - (b.fell as number))[0];
    if (first === undefined) return null;
    const row = rowOf(this.lines, s, side, first, this.zoom, this.before(first.fell as number));
    this.rows.set(key, row);
    return row;
  }

  /** The rows that lie at `t`, css px of the map. */
  before(t: number): Box[] {
    if (dead.v !== 'D') return [];
    const out: Box[] = [];
    for (const s of dead.stories) {
      if (this.leaves(s) <= t) continue;
      for (const side of [0, 1] as const)
        if (s.units.some((u) => u.side === side && u.fell !== null && u.fell < t)) out.push((this.row(s, side) as Row).box);
    }
    return out;
  }

  private axisOf(s: Story): number {
    const lines = this.lines as unknown as { field(s: Story, epoch: number): { axis: number } };
    return lines.field(s, Math.max(0, s.epochs.length - 1)).axis;
  }
}
