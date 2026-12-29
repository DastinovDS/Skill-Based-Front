/**
 * Draws the stacks: per recruiting city the front helmet with its parts as far as the unit is made, the
 * queued ones behind it, not begun, the stack at the ring while the city fights, and the made helmet on
 * its way. A pure function of the render tick. The mockup draws everything anew every frame; in the
 * client all but the part under way is baked sprites.
 */
import { Container, Graphics } from 'pixi.js';
import type { MapFile, SnapshotMsg } from '@client/protocol.gen.ts';
import type { SpriteCache } from '@client/render/bake.ts';
import { symbolScale } from '@client/render/camera.ts';
import { edgeEnds, roadPosition } from '@client/render/layout.ts';
import type { MapLayers } from '@client/render/layers.ts';
import { cpMarkSpec } from '@client/render/pieceShapes.ts';
import { ringCell } from '@client/render/recruitDrop.ts';
import { CASING, INK, WARN } from '@client/render/style.ts';
import { rallyDues } from '@client/hud/rallyDue.ts';
import { easeSettle, easeTravel } from '@client/theme/tokens.ts';
import { helmetLines } from '@client/units/helmet.ts';
import { look as fightLook } from '../fight-line-up/look.ts';
import { FIGHT, fightSizeAt, gapAt, sizeAt, stepAt, type Stand } from './looks.ts';
import { now } from './now.ts';
import { HALF, mixColor, Pen, RIM } from './pen.ts';
import { lightAt, lightOf, parts, PARTS, WHITE } from './parts.ts';
import { CAPACITY, ringOf, type Box, type Footprint, type Seat } from './seats.ts';
import type { StackNow } from './timeline.ts';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;
/** The colour goes out of a stack that stands still in a fight; well under the light of a part under way. */
const STONE = 0xc4bba6;
/** How much of it goes in a fight. */
const FADED = 0.85;
/** How strong the dots are; in a fight the front helmet differs from the queue even before its first part is in place. */
const DOTS = { queue: 0.75, queueHalt: 0.5, frontHalt: 1 } as const;
/** The dark casing round a helmet, css px. */
const PAD = 3;
/** The period of the nudge of a made unit without room, ticks. */
const NUDGE = 10;
/** The barrier before a full city, css px. */
const BAR = 4.4;

type View = SnapshotMsg['view'];

/** The seat is above or under the city, not beside it. */
const lying = (angle: number): boolean => Math.abs(Math.sin(angle)) > 0.7;
export const sideOf = (angle: number): number => (Math.cos(angle) < -0.2 ? -1 : 1);

/** The middle of the front helmet from the middle of the city, css px. */
function frontAt(angle: number, ring: number, zoom: number, w: number, gap: number): { x: number; y: number } {
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  const reach = Math.abs(c) * (HALF.x * w + PAD) + Math.abs(s) * (HALF.y * w + PAD);
  const d = ring + 3 * zoom + gap + reach;
  return { x: c * d, y: s * d };
}

const boxAt = (x: number, y: number, w: number, pad = PAD): Box => ({ x0: x - HALF.x * w - pad, x1: x + HALF.x * w + pad, y0: y - HALF.y * w - pad, y1: y + HALF.y * w + pad });

/** The boxes a stack of three covers, in full and shrunk to the ring. */
export const footprint: Footprint = (angle, ring, zoom, lean) => {
  const w = sizeAt(zoom);
  const side = sideOf(angle);
  const f = frontAt(angle, ring, zoom, w, gapAt(zoom));
  const full = [0, 1, 2].map((j) => {
    const q = stepAt(j, side);
    return boxAt(f.x + q.x * w, f.y + q.y * w, w, 1);
  });
  const v = fightSizeAt(zoom);
  const c = frontAt(angle, ring, zoom, v, FIGHT.gap);
  const small = [0, 1, 2].map((j) => {
    const q = rowAt(j, 3, angle, lean);
    return boxAt(c.x + q.x * v, c.y + q.y * v, v, 1);
  });
  return { full, small };
};

/**
 * The row at the ring: where the `j`-th helmet of `n` stands from the seat, in widths. Above or under the
 * city it lies along the ring round the seat, `lean`: to one side of it; beside the city it leads away from
 * it, `lean`: a little higher or lower.
 */
function rowAt(j: number, n: number, angle: number, lean: number): Stand {
  const x = j * FIGHT.step * sideOf(angle);
  if (!lying(angle)) return { x, y: lean * 0.7 };
  const all = (n - 1) * FIGHT.step;
  return { x: x - (all / 2) * sideOf(angle) + lean * (all / 2 + 0.5), y: 0 };
}

export class StackView {
  /** Over the pieces. */
  private readonly top = new Container({ label: 'recruit-stacks' });
  private readonly g = new Graphics();
  private readonly cp;

  constructor(
    layers: MapLayers,
    private readonly map: MapFile,
    cache: SpriteCache,
    private readonly color: number,
  ) {
    this.cp = cache.sprite(cpMarkSpec('down', 13));
    this.top.addChild(this.g, this.cp);
    layers.layer.effects.addChildAt(this.top, 0);
  }

  destroy(): void {
    this.top.destroy({ children: true });
  }

  update(zoom: number, res: number, reduced: boolean): void {
    const t0 = performance.now();
    this.g.clear();
    this.cp.visible = false;
    now.boxes.clear();
    const line = now.timeline;
    if (now.v === 'T0' || line === null || now.seats === null) return;
    this.top.scale.set(1 / zoom);
    const pen = new Pen(this.g, res);
    const t = fightLook.tick;
    // With less motion a part is there when its second is over, and nothing slides, flies or lights up.
    const ease = { step: (p: number) => (reduced ? Math.floor(p * PARTS + 1e-6) / PARTS : p) };
    for (const [id, seat] of now.seats.of) {
      const n = this.map.nodes[id];
      if (n === undefined) continue;
      const at = { x: n.x * zoom, y: n.y * zoom };
      const ring = ringOf(n.kind) * zoom;
      const raw = line.now(id, t, ease);
      const s = raw !== null && reduced ? { ...raw, small: raw.small > 0 ? 1 : 0, slide: 0, join: 1, gone: 0 } : raw;
      if (s !== null) this.stack(pen, s, seat, at, ring, zoom, t, reduced, id);
      if (!reduced) this.moving(pen, id, seat.angle, at, ring, zoom, t);
      this.landed(pen, id, at, ring, zoom, t, reduced);
    }
    now.cost = { lines: this.g.context.instructions.length, ms: performance.now() - t0 };
  }

  private stack(p: Pen, s: StackNow, { angle, lean }: Seat, at: { x: number; y: number }, ring: number, zoom: number, t: number, reduced: boolean, id: number): void {
    const side = sideOf(angle);
    const small = easeTravel(s.small);
    const { n, lost } = s;
    const w = mix(sizeAt(zoom), fightSizeAt(zoom), small);
    const gap = mix(gapAt(zoom), FIGHT.gap, small);
    const from = frontAt(angle, ring, zoom, w, gap);
    let ox = at.x + from.x;
    let oy = at.y + from.y;
    const aside = small > 0 ? this.aside(id, t, angle) * small : 0;
    ox -= Math.sin(angle) * aside;
    oy += Math.cos(angle) * aside;
    const waits = s.waits;
    if (waits) {
      // Made, but there is no room: it asks three times to be let in, then stands before the barrier (motion.md, 4.1).
      const since = t - (now.timeline?.waitsFrom(id, t) ?? t);
      const beat = reduced || since > 3 * NUDGE ? 0 : 0.5 - 0.5 * Math.cos((2 * Math.PI * since) / NUDGE);
      const step = gap - BAR - 6 + 2.5 * beat;
      ox -= Math.cos(angle) * step;
      oy -= Math.sin(angle) * step;
    }
    if (waits) this.barrier(p, angle, at, ring, zoom, w);
    const slide = easeTravel(s.slide);
    const tone = mixColor(this.color, STONE, Math.max(small * FADED, lost));
    const fade = 1 - lost;
    const spot = (j: number): { x: number; y: number } => {
      const a = stepAt(j, side);
      const b = small > 0 ? rowAt(j, n, angle, lean) : a;
      return { x: ox + mix(a.x, b.x, small) * w, y: oy + mix(a.y, b.y, small) * w + 8 * lost };
    };
    const boxes: Box[] = [];
    const last = n - 1 + (s.gone > 0 ? 1 : 0);
    for (let j = last; j >= 1; j--) {
      const f = spot(j + slide);
      let alpha = fade;
      let lift = 0;
      if (j > n - 1) {
        const q = s.gone;
        alpha *= q;
        lift = 9 * (1 - q);
      } else if (j === n - 1 && s.join < 1) {
        const q = easeSettle(s.join);
        alpha *= q;
        lift = -8 * (1 - q);
      }
      if (alpha <= 0.01) continue;
      p.blank(f.x + side * Math.abs(lift) * (j > n - 1 ? 1 : 0), f.y + lift, w, tone, alpha, mix(DOTS.queue, DOTS.queueHalt, small));
      boxes.push(boxAt(f.x, f.y, w, 1));
    }
    if (n > 0) {
      const f = spot(slide);
      const drop = n === 1 && s.join < 1 ? easeSettle(s.join) : 1;
      this.front(p, s, f.x, f.y - 8 * (1 - drop), w, tone, fade * drop, small, reduced);
      boxes.push(boxAt(f.x, f.y, w, 1));
      if (small > 0.4 && lost === 0) boxes.push(this.bars(p, spot(0), spot(n - 1), w, angle, clamp((small - 0.4) / 0.6), aside));
      this.short(id, f, w, small);
    }
    // A line-up looks for its ground once, as the fight begins: it keeps clear of the row the stack turns into.
    if (small < 1 && s.halt) {
      const by = this.aside(id, t, angle);
      const [dx, dy] = [at.x - Math.sin(angle) * by, at.y + Math.cos(angle) * by];
      boxes.push(...footprint(angle, ring, zoom, lean).small.map((b) => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy })));
    }
    if (boxes.length > 0)
      now.boxes.set(id, boxes.reduce((a, b) => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) })));
  }

  /** Why it waits: the way into the full city is barred. */
  private barrier(p: Pen, angle: number, at: { x: number; y: number }, ring: number, zoom: number, w: number): void {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const d = ring + 3 * zoom + BAR / 2 + 2;
    const half = w * 0.42;
    // Along the ring by `u`, outward by `v`.
    const spot = (u: number, v: number): [number, number] => [at.x + c * (d + v) - s * u, at.y + s * (d + v) + c * u];
    const box = (u: number, v: number): number[] => [...spot(-u, -v), ...spot(u, -v), ...spot(u, v), ...spot(-u, v)];
    p.g.poly(box(half + 1.6, BAR / 2 + 1.6)).fill(CASING);
    p.g.poly(box(half, BAR / 2)).fill(WARN);
    for (let u = -half + 4; u < half - 2; u += 7) p.g.poly([...spot(u, -BAR / 2), ...spot(u + 3, -BAR / 2), ...spot(u + 5, BAR / 2), ...spot(u + 2, BAR / 2)]).fill(CASING);
  }

  /** How far the shrunk stack moves along the ring to make room for an attack over its side, css px; the row beside a city is only one helmet high. */
  private aside(id: number, t: number, angle: number): number {
    const road = now.timeline?.fightOf(id, t)?.road ?? null;
    const e = road === null ? undefined : this.map.edges[road];
    const [a, b] = [this.map.nodes[id], e === undefined ? undefined : this.map.nodes[e.a === id ? e.b : e.a]];
    if (a === undefined || b === undefined) return 0;
    let d = angle - Math.atan2(b.y - a.y, b.x - a.x);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return Math.sign(d || 1) * (lying(angle) ? 16 : 5) * clamp((1.75 - Math.abs(d)) / 0.8);
  }

  /** The unit under way: its parts on the helmet that is not begun; made and without room it is whole and amber. */
  private front(p: Pen, s: StackNow, x: number, y: number, w: number, tone: number, alpha: number, small: number, still: boolean): void {
    if (s.waits) {
      p.ground(x, y, w, alpha);
      p.spent(x, y, w, tone, alpha);
      p.whole(x, y, w, WARN, alpha);
      return;
    }
    p.blank(x, y, w, tone, alpha, mix(DOTS.queue, DOTS.frontHalt, small));
    parts(p, x, y, w, s.p, tone, lightOf(this.color), alpha, small, still);
  }

  /** Two strokes: nothing is made now. They stand at the end away from the attack, beside the city at the outer end. */
  private bars(p: Pen, a: { x: number; y: number }, b: { x: number; y: number }, w: number, angle: number, alpha: number, aside: number): Box {
    const out = lying(angle) ? (aside > 0.5 ? 1 : -1) : sideOf(angle);
    const x = (out > 0 ? Math.max(a.x, b.x) : Math.min(a.x, b.x)) + out * (HALF.x * w + 8);
    const y = a.y;
    for (const [wide, c] of [[5.4, CASING], [2.2, INK]] as const) {
      for (const d of [-2.6, 2.6]) p.g.moveTo(x + d, y - 4).lineTo(x + d, y + 4);
      p.g.stroke({ width: wide, color: c, alpha, cap: wide > 4 ? 'round' : 'butt' });
    }
    return { x0: x - 5, x1: x + 5, y0: y - 6, y1: y + 6 };
  }

  /** The walk to the rally point the CP do not pay now: the client's own mark (#930), at the front helmet. */
  private short(id: number, f: { x: number; y: number }, w: number, small: number): void {
    const line = now.timeline;
    const view = now.view(Math.floor(fightLook.tick));
    if (line === null || view === null || small > 0.3) return;
    const due = rallyDues(view.nodes, 0, view.me.cp, line.unit, 50).find((d) => d.node === id && d.slot === 0);
    if (due?.short !== true) return;
    this.cp.visible = true;
    this.cp.position.set(f.x + HALF.x * w + 9, f.y + HALF.y * w - 4);
  }

  /** The made helmet: into the city, or round the ring to the road of its rally point. */
  private moving(p: Pen, id: number, angle: number, at: { x: number; y: number }, ring: number, zoom: number, t: number): void {
    const m = now.timeline?.moving(id, t);
    if (m === undefined) return;
    const q = clamp((t - m.t) / m.span);
    const w0 = sizeAt(zoom);
    const f = frontAt(angle, ring, zoom, w0, gapAt(zoom));
    const e = easeTravel(q);
    let x = at.x + f.x * (1 - e);
    let y = at.y + f.y * (1 - e);
    let w = mix(w0, Math.min(w0 * 1.05, ring * 1.1), e);
    let alpha = 1 - clamp((q - 0.86) / 0.14);
    if (m.walks) {
      const to = this.road(m.group, Math.ceil(m.t + m.span), zoom);
      if (to !== null) {
        const [a0, r0] = [angle, Math.hypot(f.x, f.y)];
        let a1 = Math.atan2(to.y - at.y, to.x - at.x);
        while (a1 - a0 > Math.PI) a1 -= 2 * Math.PI;
        while (a1 - a0 < -Math.PI) a1 += 2 * Math.PI;
        const a = mix(a0, a1, easeTravel(q));
        const r = Math.max(mix(r0, Math.hypot(to.x - at.x, to.y - at.y), easeTravel(q)), ring + 12);
        x = at.x + Math.cos(a) * r;
        y = at.y + Math.sin(a) * r;
        w = mix(w0, 24 * 1.34 * symbolScale(24, zoom) * zoom, e);
        alpha = 1;
      }
    }
    p.ground(x, y, w, alpha);
    p.spent(x, y, w, this.color, alpha);
    // The shell is in its place now: its light goes out on the first steps.
    p.whole(x, y, w, this.color, alpha);
    p.line(RIM, x, y, w, helmetLines(w).edge, lightOf(this.color), alpha * lightAt(1 + (t - m.t) / 10));
  }

  /** Where an own group is on its road at a film tick, css px of the map. */
  private road(group: string, i: number, zoom: number): { x: number; y: number } | null {
    const g = now.view(i)?.groups.find((x) => x.id === group);
    if (g === undefined || g.location.kind !== 'edge') return null;
    const e = this.map.edges[g.location.edge];
    const ends = edgeEnds(this.map, g.location.edge);
    if (e === undefined || ends === undefined) return null;
    const w = roadPosition(ends.a, ends.b, e.a === g.location.from_node, g.location.progress, undefined);
    return { x: w.x * zoom, y: w.y * zoom };
  }

  /** It is in the city: the new cell of the capacity ring lights up. */
  private landed(p: Pen, id: number, at: { x: number; y: number }, ring: number, zoom: number, t: number, reduced: boolean): void {
    const m = now.timeline?.arrived(id, t, 5);
    const n = this.map.nodes[id];
    if (m === undefined || n === undefined || reduced) return;
    const view = now.view(Math.floor(t));
    const units = view?.groups.filter((g) => g.location.kind === 'node' && g.location.node === id).reduce((s, g) => s + g.units, 0) ?? 1;
    const capacity = CAPACITY[n.kind];
    const c = ringCell(capacity, units - 1);
    const q = clamp((t - m.t - m.span) / 5);
    for (const [width, alpha] of [[11, 0.22], [7, 0.4], [4, 1]] as const) {
      p.g.moveTo(at.x + ring * Math.cos(c.from), at.y + ring * Math.sin(c.from)).arc(at.x, at.y, ring, c.from, c.to);
      p.g.stroke({ width: width * zoom, color: WHITE, alpha: alpha * (1 - q) });
    }
  }
}
