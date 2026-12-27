/**
 * Draws the stacks: per recruiting city the front helmet with its outline as far as the unit is made, the
 * queued ones behind it, the free places of a selected city, the stack at the ring while the city fights,
 * and the made helmet on its way. A pure function of the render tick. The mockup draws everything anew
 * every frame; in the client all but the line being drawn is baked sprites.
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
import { look as fightLook } from '../fight-line-up/look.ts';
import { gapAt, lookOf, sizeAt, type Look, type Stand } from './looks.ts';
import { now } from './now.ts';
import { HALF, mixColor, outline, Pen, STROKES, UNDER, WHOLE } from './pen.ts';
import { plan, plates } from './plates.ts';
import { CAPACITY, ringOf, type Box, type Footprint, type Seat } from './seats.ts';
import type { StackNow } from './timeline.ts';

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
const mix = (a: number, b: number, q: number): number => a + (b - a) * q;
/** The colour goes out of a stack that stands still in a fight. */
const STONE = 0xa79f8c;
/** The dark casing round a helmet, css px. */
const PAD = 3;
/** The period of the nudge of a made unit without room, ticks. */
const NUDGE = 10;
/** The barrier before a full city, css px. */
const BAR = 4.4;

type View = SnapshotMsg['view'];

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
export const footprint = (l: Look): Footprint => (angle, ring, zoom, lean) => {
  const w = sizeAt(l, zoom);
  const f = frontAt(angle, ring, zoom, w, gapAt(l, zoom));
  const side = sideOf(angle);
  const full = [0, 1, 2].map((j) => {
    const q = l.queue.at(j, side, angle);
    return boxAt(f.x + q.x * w, f.y + q.y * w, w * q.s, 1);
  });
  if (l.small.mode === 'behind') return { full, small: [] };
  const v = w * l.small.k;
  const c = frontAt(angle, ring, zoom, v * l.small.front, 2);
  const small = [0, 1, 2].map((j) => {
    const q = smallAt(l, j, 3, angle, lean);
    return boxAt(c.x + q.x * v, c.y + q.y * v, v * q.s, 1);
  });
  return { full, small };
};

/** The stack at the ring: where the `j`-th helmet of `n` stands from the seat, in widths; `lean`: the row to one side of it. */
function smallAt(l: Look, j: number, n: number, angle: number, lean: number): Stand {
  const f = l.small.front;
  const s = j === 0 ? f : 1;
  // From the middle of the front one: half of it, then the queued ones.
  const step = j === 0 ? 0 : 0.5 * f * 0.92 + 0.42 + (j - 1) * 0.84;
  const all = n < 2 ? 0 : 0.5 * f * 0.92 + 0.42 + (n - 2) * 0.84;
  switch (l.small.mode) {
    case 'row': {
      const d = step - all / 2 + lean * (all / 2 + 0.5);
      return Math.abs(Math.sin(angle)) > 0.7 ? { x: d, y: 0, s } : { x: 0, y: d, s };
    }
    case 'behind':
      return { x: -j, y: 0, s };
    case 'dots':
      return { x: 0, y: 0, s: 1 };
  }
}

export class StackView {
  /** Over the pieces; `behind` lies under the cities, for helmets that duck behind the ring. */
  private readonly top = new Container({ label: 'recruit-stacks' });
  private readonly behind = new Container({ label: 'recruit-behind' });
  private readonly g = new Graphics();
  private readonly b = new Graphics();
  private readonly cp;

  constructor(
    layers: MapLayers,
    private readonly map: MapFile,
    cache: SpriteCache,
    private readonly color: number,
  ) {
    this.cp = cache.sprite(cpMarkSpec('down', 13));
    this.top.addChild(this.g, this.cp);
    this.behind.addChild(this.b);
    layers.layer.effects.addChildAt(this.top, 0);
    layers.layer.forts.addChild(this.behind);
  }

  destroy(): void {
    this.top.destroy({ children: true });
    this.behind.destroy({ children: true });
  }

  update(zoom: number, res: number, reduced: boolean): void {
    const t0 = performance.now();
    this.g.clear();
    this.b.clear();
    this.cp.visible = false;
    now.boxes.clear();
    const line = now.timeline;
    if (now.v === 'T0' || line === null || now.seats === null) return;
    this.top.scale.set(1 / zoom);
    this.behind.scale.set(1 / zoom);
    const l = lookOf(now.v);
    const pen = new Pen(this.g, res);
    const under = new Pen(this.b, res);
    const t = fightLook.tick;
    // With less motion a plate is there when its second is over (the line grows in six steps), and nothing slides, flies or pops.
    const ease = reduced ? { step: (p: number) => Math.floor(p * (now.progress === 'fan' ? 3 : 6) + 1e-6) / (now.progress === 'fan' ? 3 : 6) } : { step: (p: number) => p };
    for (const [id, seat] of now.seats.of) {
      const n = this.map.nodes[id];
      if (n === undefined) continue;
      const at = { x: n.x * zoom, y: n.y * zoom };
      const ring = ringOf(n.kind) * zoom;
      const raw = line.now(id, t, ease);
      const s = raw !== null && reduced ? { ...raw, small: raw.small > 0 ? 1 : 0, slide: 0, join: 1, gone: 0 } : raw;
      const node = fightLook.nodes[id] as View['nodes'][number] | undefined;
      const picked = now.selected === id && node?.owner === 0 && node.has_barracks === true;
      if (s !== null || picked) this.stack(pen, under, l, s, seat, at, ring, zoom, picked, t, reduced, id);
      if (!reduced) this.moving(pen, l, id, seat.angle, at, ring, zoom, t);
      this.landed(pen, id, at, ring, zoom, t, reduced);
    }
    now.cost = { lines: this.g.context.instructions.length + this.b.context.instructions.length, ms: performance.now() - t0 };
  }

  private stack(pen: Pen, under: Pen, l: Look, s: StackNow | null, { angle, lean }: Seat, at: { x: number; y: number }, ring: number, zoom: number, picked: boolean, t: number, reduced: boolean, id: number): void {
    const w0 = sizeAt(l, zoom);
    const side = sideOf(angle);
    const small = easeTravel(s?.small ?? 0);
    const n = s?.n ?? 0;
    const w = w0 * mix(1, l.small.k, small);
    const gap = mix(gapAt(l, zoom), l.small.mode === 'behind' ? -w * 0.42 : l.gap < 0 ? -2 : 2, small);
    const from = frontAt(angle, ring, zoom, w * mix(1, l.small.front, small), gap);
    let ox = at.x + from.x;
    let oy = at.y + from.y;
    const aside = small > 0 ? this.aside(id, t, angle) * small : 0;
    ox -= Math.sin(angle) * aside;
    oy += Math.cos(angle) * aside;
    const waits = s?.waits === true;
    if (waits) {
      // Made, but there is no room: it asks three times to be let in, then stands before the barrier (motion.md, 4.1).
      const since = t - (now.timeline?.waitsFrom(id, t) ?? t);
      const beat = reduced || since > 3 * NUDGE ? 0 : 0.5 - 0.5 * Math.cos((2 * Math.PI * since) / NUDGE);
      const step = gap - BAR - 6 + 2.5 * beat;
      ox -= Math.cos(angle) * step;
      oy -= Math.sin(angle) * step;
    }
    if (waits) this.barrier(pen, angle, at, ring, zoom, w);
    const slide = easeTravel(s?.slide ?? 0);
    const lost = s?.lost ?? 0;
    const tone = mixColor(this.color, STONE, Math.max(small * 0.85, lost));
    const place = (j: number): Stand => {
      const a = l.queue.at(j, side, angle);
      if (small <= 0) return a;
      const lo = Math.floor(j);
      const p = smallAt(l, lo, n, angle, lean);
      const q = smallAt(l, Math.min(lo + 1, 2), n, angle, lean);
      const b = { x: mix(p.x, q.x, j - lo), y: mix(p.y, q.y, j - lo), s: mix(p.s, q.s, j - lo) };
      return { x: mix(a.x, b.x, small), y: mix(a.y, b.y, small), s: mix(a.s, b.s, small) };
    };
    const duck = l.small.mode === 'behind' && small > 0.55;
    const p = duck ? under : pen;
    const fade = 1 - lost;
    const sink = 8 * lost;
    const spot = (j: number): { x: number; y: number; w: number } => {
      const q = place(j);
      if (l.small.mode === 'behind' && small > 0) {
        // Behind the ring: each crown keeps its own place on it.
        // They stand one after another, away from the VP lozenge.
        const a = angle + (aside - j * w * 1.1 * small) / Math.max(1, ring + 3 * zoom + w * 0.4);
        const f = frontAt(a, ring, zoom, w, gap);
        const full = { x: ox + q.x * w, y: oy + q.y * w };
        return { x: mix(full.x, at.x + f.x, small), y: mix(full.y, at.y + f.y, small) + sink, w: w * q.s };
      }
      return { x: ox + q.x * w, y: oy + q.y * w + sink, w: w * q.s };
    };
    const boxes: Box[] = [];
    // The free places of the queue, only while the city is selected and nothing fights there.
    if (picked && small < 0.5) {
      for (let j = 2; j >= n; j--) {
        const f = spot(j);
        pen.ground(f.x, f.y, f.w, l.line.casing * 0.7, 0.34);
        pen.dots(f.x, f.y, f.w, 3.4, 0.85, INK, 0.9, j > 0 ? spot(j - 1) : undefined);
      }
    }
    const last = n - 1 + ((s?.gone ?? 0) > 0 ? 1 : 0);
    const dots = l.small.mode === 'dots' ? clamp((small - 0.35) / 0.65) : 0;
    for (let j = last; j >= 1; j--) {
      const f = spot(j + slide);
      let alpha = fade * (1 - dots);
      let lift = 0;
      if (j > n - 1) {
        const q = s?.gone ?? 0;
        alpha *= q;
        lift = 9 * (1 - q);
      } else if (j === n - 1 && (s?.join ?? 1) < 1) {
        const q = easeSettle(s?.join ?? 1);
        alpha *= q;
        lift = -8 * (1 - q);
      }
      if (alpha <= 0.01) continue;
      this.queued(p, l, f.x + side * Math.abs(lift) * (j > n - 1 ? 1 : 0), f.y + lift, f.w, tone, alpha, small);
      boxes.push(boxAt(f.x, f.y, f.w, 1));
    }
    if (s !== null && n > 0) {
      const f = spot(slide);
      const drop = n === 1 && s.join < 1 ? easeSettle(s.join) : 1;
      this.front(p, l, s, f.x, f.y - 8 * (1 - drop), f.w, tone, fade * drop, small, slide, waits);
      boxes.push(boxAt(f.x, f.y, f.w, 1));
      if (dots > 0) this.tally(pen, n, f.x, f.y, f.w, tone, dots * fade, angle, aside);
      if (l.small.bars && small > 0.4 && lost === 0) boxes.push(this.bars(pen, spot(0), spot(Math.max(0, n - 1)), angle, clamp((small - 0.4) / 0.6), aside, dots > 0 ? 7 * n - 1 : 0));
      this.short(id, f, w, small);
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

  /** How far the shrunk stack moves along the ring to make room for an attack over its side, css px. */
  private aside(id: number, t: number, angle: number): number {
    const road = now.timeline?.fightOf(id, t)?.road ?? null;
    const e = road === null ? undefined : this.map.edges[road];
    const [a, b] = [this.map.nodes[id], e === undefined ? undefined : this.map.nodes[e.a === id ? e.b : e.a]];
    if (a === undefined || b === undefined) return 0;
    let d = angle - Math.atan2(b.y - a.y, b.x - a.x);
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return Math.sign(d || 1) * 16 * clamp((1.75 - Math.abs(d)) / 0.8);
  }

  /** A queued helmet: the plain outline of a unit that is still to be made. */
  private queued(p: Pen, l: Look, x: number, y: number, w: number, tone: number, alpha: number, small: number): void {
    p.ground(x, y, w, l.line.casing * mix(1, 0.72, small), alpha);
    p.spent(x, y, w, tone, alpha);
    p.lines(WHOLE, x, y, w, l.queue.width * mix(1, 0.92, small), tone, alpha * l.queue.alpha);
  }

  private front(p: Pen, l: Look, s: StackNow, x: number, y: number, w: number, tone: number, alpha: number, small: number, slide: number, waits: boolean): void {
    const wide = l.line.width * mix(1, 0.78, small);
    p.ground(x, y, w, l.line.casing * mix(1, 0.78, small), alpha);
    const fan = now.progress === 'fan';
    p.spent(x, y, w, tone, alpha * (waits ? 1 : fan ? 0 : l.inside));
    if (waits) {
      p.lines(WHOLE, x, y, w, Math.max(2.2, wide), WARN, alpha);
      return;
    }
    // The line is lighter than the queued ones: it is what the eye should find.
    const ink = mixColor(tone, 0xffffff, (fan ? 0.12 : 0.3) * (1 - small));
    if (fan) {
      plan(p, x, y, w, tone, alpha * 0.85);
      if (slide > 0) p.lines(WHOLE, x, y, w, l.queue.width, tone, alpha * l.queue.alpha * slide);
      plates(p, x, y, w, s.p, tone, ink, alpha, l.plate, small);
      return;
    }
    // What is still to be drawn. A helmet that has just come forward keeps its queued outline a moment.
    if (l.line.guide === 'dots') p.dots(x, y, w, 3.1, 0.62, tone, alpha * 0.85);
    else if (l.line.guide === 'dim') p.lines(WHOLE, x, y, w, wide * 0.55, tone, alpha * 0.36);
    else p.lines(STROKES.flat(), x, y, w, 0.9, tone, alpha * 0.42);
    if (slide > 0) p.lines(WHOLE, x, y, w, l.queue.width, tone, alpha * l.queue.alpha * slide);
    if (l.line.way === 'strokes') {
      const k = Math.min(6, s.p * 6);
      const done = Math.floor(k + 1e-6);
      for (let i = 0; i < done; i++) p.lines(STROKES[i] ?? [], x, y, w, wide, ink, alpha);
      // A new stroke is ivory for a moment, then takes the colour.
      const since = k - done;
      if (done > 0 && done < 6 && since < 0.45 && small < 0.5) p.lines(STROKES[done - 1] ?? [], x, y, w, wide, INK, alpha * (1 - since / 0.45));
      return;
    }
    const d = outline(l.line.way, s.p);
    p.lines(d.lines, x, y, w, wide, ink, alpha);
    if (small > 0.5 || s.p >= 1) return;
    if (l.line.head === 'comet') {
      for (let i = 0; i < 5; i++) {
        const tail = outline(l.line.way, Math.max(0, s.p - 0.045 * (5 - i)));
        const cut = d.lines.map((q, k) => q.slice(Math.max(0, (tail.lines[k]?.length ?? 1) - 1)));
        p.lines(cut, x, y, w, wide, INK, alpha * 0.34);
      }
    }
    if (l.line.head !== 'none') for (const h of d.heads) p.head(h, x, y, w, l.line.head === 'comet' ? 1.9 : 2.5, alpha);
  }

  /** The count of the shrunk stack of "Edges": a dot a queued unit, beside its one helmet. */
  private tally(p: Pen, n: number, x: number, y: number, w: number, tone: number, alpha: number, angle: number, aside: number): void {
    const up = Math.abs(Math.sin(angle)) > 0.7;
    for (let j = 1; j < n; j++) {
      const a = up ? { x: x + (aside > 0.5 ? 1 : -1) * (HALF.x * w + 2 + 7 * j), y: y + 2 } : { x: x + (j - 1.5 + (3 - n) / 2) * 7, y: y - HALF.y * w - 6 };
      p.g.circle(a.x, a.y, 4.2).fill({ color: CASING, alpha });
      p.g.circle(a.x, a.y, 2.5).fill({ color: tone, alpha });
    }
  }

  /** Two strokes: nothing is made now. */
  private bars(p: Pen, a: { x: number; y: number; w: number }, b: { x: number; y: number; w: number }, angle: number, alpha: number, aside: number, past: number): Box {
    const up = Math.abs(Math.sin(angle)) > 0.7;
    // On the end away from the attack.
    const out = aside > 0.5 ? 1 : -1;
    const x = up ? (out > 0 ? Math.max(a.x, b.x) : Math.min(a.x, b.x)) + out * (HALF.x * a.w + 8 + past) : (a.x + b.x) / 2;
    const y = up ? a.y : aside < -0.5 ? Math.max(a.y, b.y) + HALF.y * a.w + 10 : Math.min(a.y, b.y) - HALF.y * a.w - 9 - (past > 0 ? 8 : 0);
    for (const [w, c] of [[5.4, CASING], [2.2, INK]] as const) {
      for (const d of [-2.6, 2.6]) p.g.moveTo(x + d, y - 4).lineTo(x + d, y + 4);
      p.g.stroke({ width: w, color: c, alpha, cap: w > 4 ? 'round' : 'butt' });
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
  private moving(p: Pen, l: Look, id: number, angle: number, at: { x: number; y: number }, ring: number, zoom: number, t: number): void {
    const m = now.timeline?.moving(id, t);
    if (m === undefined) return;
    const q = clamp((t - m.t) / m.span);
    const w0 = sizeAt(l, zoom);
    const f = frontAt(angle, ring, zoom, w0, gapAt(l, zoom));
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
    // The outline has just closed: it lights up once.
    const flash = 1 - clamp(q / 0.4);
    p.ground(x, y, w, 6.5, alpha);
    p.spent(x, y, w, this.color, alpha);
    p.lines([...WHOLE, UNDER], x, y, w, 2.2, this.color, alpha);
    // The seams close on the way.
    if (now.progress === 'fan' && q < 0.45) plates(p, x, y, w, 1, this.color, this.color, alpha * (1 - q / 0.45), l.plate, 0);
    if (flash > 0) p.lines(WHOLE, x, y, w, 2.6, INK, alpha * flash);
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
      p.g.stroke({ width: width * zoom, color: 0xfffaf0, alpha: alpha * (1 - q) });
    }
  }
}
