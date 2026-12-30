/**
 * Draws the recruit stacks over the cities (#1084, ui-style 87): the unit under way with its three parts in
 * front, the queued ones on steps behind it; small and still at the edge while the city fights; amber before
 * a barrier when a made unit has no room; and the made helmets on their way into the city, or round it to the
 * road of their rally point. What to show comes from `RecruitTeller`, where from `recruitLayout.ts`; all of it
 * is baked sprites. In CSS px, over the pieces.
 */
import { Container } from 'pixi.js';
import type { RenderFrame, RenderGroup } from '../net/interpolate.ts';
import type { NodeView, PlayerId } from '../protocol.gen.ts';
import { rallyDues } from '../hud/rallyDue.ts';
import { easeSettle, easeTravel } from '../theme/tokens.ts';
import { HELMET_SCALE } from '../units/helmet.ts';
import type { BakedSprite, SpriteCache } from './bake.ts';
import { symbolScale, type Point } from './camera.ts';
import { edgeEnds, roadPosition } from './layout.ts';
import { edgeLines } from './placeLayout.ts';
import { RecruitHelmet } from './recruitHelmet.ts';
import {
  HALF,
  asideAt,
  boxAt,
  clamp01,
  enterAt,
  fightSizeAt,
  footprint,
  frontAt,
  gapAt,
  lightAt,
  lying,
  mix,
  mixColor,
  moveBox,
  nudgeAt,
  partsAt,
  rowAt,
  sideOf,
  sizeAt,
  stepAt,
  walkAt,
  type Box,
  type Seat,
} from './recruitLayout.ts';
import { findSeat, type Ground } from './recruitSeats.ts';
import { bakedSize, barrierSpec, barsSpec, shortSpec } from './recruitShapes.ts';
import type { Made, StackNow } from './recruitTeller.ts';
import { RECRUIT, UNIT_SIDES, WARN, type PlayerColours } from './style.ts';

/** The sprites of the stack of one city. */
interface Stack {
  readonly root: Container;
  /** From the front one to the last one behind it. */
  readonly helmets: RecruitHelmet[];
  readonly barrier: BakedSprite;
  readonly bars: BakedSprite;
  readonly short: BakedSprite;
  /** A made unit on its way. */
  readonly made: RecruitHelmet;
  /** What it covers now, CSS px from the middle of the city. */
  boxes: readonly Box[];
}

export class RecruitView {
  private readonly root = new Container({ label: 'recruit-stacks' });
  private readonly stacks = new Map<number, Stack>();
  private readonly seats = new Map<number, Seat>();
  /** The cities whose next walk to the rally point the CP do not pay now. */
  private shorts: ReadonlySet<number> = new Set();
  private nodes: readonly NodeView[] | null = null;
  private zoom = 1;
  /** Ticks a unit takes. */
  private unit = 1;

  constructor(
    layer: Container,
    private readonly ground: Ground,
    private readonly me: PlayerId,
    private readonly cache: SpriteCache,
    private readonly colours: PlayerColours,
  ) {
    layer.addChildAt(this.root, 0);
  }

  destroy(): void {
    this.root.destroy({ children: true });
    this.stacks.clear();
  }

  /** `frame`: as it came, with the group of every made unit; `rally`: ticks a unit takes, and the CP of a walk. */
  update(
    frame: RenderFrame,
    stacks: ReadonlyMap<number, StackNow>,
    made: readonly Made[],
    zoom: number,
    still: boolean,
    rally: { readonly unit: number | null; readonly cost: number },
  ): void {
    this.zoom = zoom;
    this.unit = rally.unit ?? 1;
    const { view } = frame.base;
    if (view.nodes !== this.nodes) {
      this.nodes = view.nodes;
      const dues = rallyDues(view.nodes, this.me, view.me.cp, rally.unit ?? 0, rally.cost);
      this.shorts = new Set(dues.filter((d) => d.slot === 0 && d.short).map((d) => d.node));
    }
    for (const [id, stack] of this.stacks) {
      if (stacks.has(id) || made.some((m) => m.node === id)) continue;
      stack.root.visible = false;
      stack.boxes = [];
    }
    for (const [id, now] of stacks) this.draw(id, now, still);
    for (const m of made) this.fly(m, frame);
    for (const [id, stack] of this.stacks) {
      if (!stacks.has(id)) this.clear(stack);
      if (!made.some((m) => m.node === id)) stack.made.hide();
    }
  }

  /**
   * The room of the stack of the city `node`, CSS px from its middle at `zoom`: as it stands and as the row
   * of a fight that came by `road`; `null`: it has none. By the queue the view tells alone, not by what is
   * drawn now: the line-ups of the fights find their ground by it, after a seek too (#1136).
   */
  fixedBoxes(
    node: NodeView,
    zoom: number,
    road: number | null,
  ): { readonly full: readonly Box[]; readonly row: readonly Box[] } | null {
    const count = node.owner === null ? 0 : (node.recruit_queue ?? 0);
    if (count <= 0) return null;
    const seat = this.seatOf(node.id);
    const { full, small } = footprint(seat, this.edgeOf(node.id, zoom), zoom);
    const by = asideAt(seat.angle, this.roadAngle(node.id, road));
    const [x, y] = [-Math.sin(seat.angle) * by, Math.cos(seat.angle) * by];
    return { full: full.slice(0, count), row: small.map((b) => moveBox(b, x, y)) };
  }

  /** The boxes of the stack of one city, CSS px from its middle. */
  boxesOf(id: number): readonly Box[] {
    return this.stacks.get(id)?.boxes ?? [];
  }

  /** The seat of a city, looked for once. */
  seatOf(id: number): Seat {
    let seat = this.seats.get(id);
    if (seat === undefined) {
      seat = findSeat(this.ground, id);
      this.seats.set(id, seat);
    }
    return seat;
  }

  private stackAt(id: number): Stack {
    let stack = this.stacks.get(id);
    if (stack === undefined) {
      const root = this.root.addChild(new Container({ label: `recruit-${String(id)}` }));
      const barrier = root.addChild(this.cache.sprite());
      const helmets = [3, 2, 1, 0].map(() => new RecruitHelmet(this.cache));
      for (const h of helmets) root.addChild(h.root);
      const bars = root.addChild(this.cache.sprite(barsSpec()));
      const short = root.addChild(this.cache.sprite(shortSpec()));
      const made = new RecruitHelmet(this.cache);
      root.addChild(made.root);
      stack = { root, helmets: helmets.reverse(), barrier, bars, short, made, boxes: [] };
      this.stacks.set(id, stack);
    }
    const node = this.ground.map.nodes[id];
    stack.root.visible = true;
    stack.root.position.set(node?.x ?? 0, node?.y ?? 0);
    stack.root.scale.set(1 / this.zoom);
    return stack;
  }

  private clear(stack: Stack): void {
    for (const h of stack.helmets) h.hide();
    for (const s of [stack.barrier, stack.bars, stack.short]) s.visible = false;
    stack.boxes = [];
  }

  private edgeOf(id: number, zoom = this.zoom): number {
    const radius = this.ground.radiusOf(id);
    return edgeLines({ kind: 'city', side: 'own', radius }, zoom).outer;
  }

  private draw(id: number, now: StackNow, still: boolean): void {
    const stack = this.stackAt(id);
    this.clear(stack);
    const { zoom } = this;
    const F = RECRUIT.fight;
    const seat = this.seatOf(id);
    const { angle } = seat;
    const edge = this.edgeOf(id);
    const { count, lost } = now;
    const small = easeTravel(now.small);
    const w = mix(sizeAt(zoom), fightSizeAt(zoom), small);
    const gap = mix(gapAt(zoom), F.gap, small);
    const from = frontAt(angle, edge, w, gap);
    const by = asideAt(angle, this.roadAngle(id, now.road));
    let ox = from.x - Math.sin(angle) * by * small;
    let oy = from.y + Math.cos(angle) * by * small;
    if (now.waits !== null) {
      const { bar, apart } = RECRUIT.full;
      const step = gap - bar.width - apart + (still ? 0 : nudgeAt(now.waits));
      ox -= Math.cos(angle) * step;
      oy -= Math.sin(angle) * step;
      this.barrier(stack.barrier, angle, edge, w);
    }
    const slide = easeTravel(now.slide);
    const color = this.colours[now.owner];
    const tone = mixColor(color, F.stone.color, Math.max(small * F.stone.share, lost));
    const spot = (j: number): Point => {
      const step = stepAt(j, angle);
      const row = small > 0 ? rowAt(j, count, seat) : step;
      return {
        x: ox + mix(step.x, row.x, small) * w,
        y: oy + mix(step.y, row.y, small) * w + RECRUIT.lost.sinks * lost,
      };
    };
    const boxes: Box[] = [];
    const dots = mix(RECRUIT.dots.queued, F.dots.queued, small);
    const joined = easeSettle(now.join);
    stack.helmets.forEach((helmet, j) => {
      const taken = j === count && now.gone > 0;
      if (j >= count && !taken) return;
      let alpha = 1 - lost;
      let { x, y } = spot(j + slide);
      if (taken) {
        alpha *= now.gone;
        x += sideOf(angle) * RECRUIT.leave.by * (1 - now.gone);
        y += RECRUIT.leave.by * (1 - now.gone);
      } else {
        boxes.push(boxAt(x, y, w));
        if (j === count - 1) {
          alpha *= joined;
          y -= RECRUIT.join.by * (1 - joined);
        }
      }
      if (j > 0) helmet.blank(x, y, w, tone, alpha, dots);
      else if (now.waits !== null) helmet.whole(x, y, w, color, WARN, alpha, 0);
      else {
        const strong = mix(RECRUIT.dots.queued, F.dots.front, small);
        helmet.making(x, y, w, tone, alpha, strong, partsAt(now.made, small, still), small);
      }
    });
    if (count > 0 && lost === 0) {
      const shown = clamp01((small - 0.4) / 0.6);
      if (shown > 0)
        boxes.push(this.bars(stack.bars, spot(0), spot(count - 1), w, angle, shown, by));
      if (small <= 0.3 && this.shorts.has(id)) {
        const front = spot(slide);
        const { x, y } = RECRUIT.short;
        stack.short.visible = true;
        stack.short.position.set(front.x + HALF.x * w + x, front.y + HALF.y * w + y);
      }
    }
    stack.boxes = boxes;
  }

  /** Why it waits: the way into the full city is barred. */
  private barrier(sprite: BakedSprite, angle: number, edge: number, w: number): void {
    const { width, air } = RECRUIT.full.bar;
    const d = edge + air + width / 2;
    const size = bakedSize(w);
    sprite.visible = true;
    sprite.set(barrierSpec(size));
    sprite.scale.set(w / size, 1);
    sprite.position.set(Math.cos(angle) * d, Math.sin(angle) * d);
    sprite.rotation = angle + Math.PI / 2;
  }

  /** Nothing is made now: at the end away from the attack, beside a city at the outer end. */
  private bars(
    sprite: BakedSprite,
    first: Point,
    last: Point,
    w: number,
    angle: number,
    alpha: number,
    aside: number,
  ): Box {
    // The row has moved along the edge away from the attack: over the city that is right for a turn on.
    const away = aside * -Math.sin(angle);
    const out = lying(angle) ? (away > 0.5 ? 1 : -1) : sideOf(angle);
    const end = out > 0 ? Math.max(first.x, last.x) : Math.min(first.x, last.x);
    const x = end + out * (HALF.x * w + RECRUIT.fight.bars.off);
    sprite.visible = true;
    sprite.alpha = alpha;
    sprite.position.set(x, first.y);
    return { x0: x - 5, x1: x + 5, y0: first.y - 6, y1: first.y + 6 };
  }

  private fly(m: Made, frame: RenderFrame): void {
    const age = frame.tick - m.tick;
    const q = clamp01(age / m.span);
    const { zoom } = this;
    const seat = this.seatOf(m.node);
    const edge = this.edgeOf(m.node);
    const color = this.colours[m.player];
    let at = enterAt(q, seat, edge, zoom);
    if (m.walks) {
      const to = this.wayOf(
        frame.groups.find((g) => g.group.id === m.group),
        m.node,
      );
      const side = UNIT_SIDES[0];
      if (to !== null)
        at = walkAt(q, seat, edge, zoom, to, side * HELMET_SCALE * symbolScale(side, zoom) * zoom);
    }
    // The shell has just come down: its light goes out on the first steps.
    const light = lightAt(1 + (age * RECRUIT.parts.count) / this.unit);
    this.stackAt(m.node).made.whole(at.x, at.y, at.w, color, color, at.alpha, light);
  }

  /** Where a group walks on its road out of the city, CSS px from its middle; `null`: it has no way yet. */
  private wayOf(walker: RenderGroup | undefined, node: number): Point | null {
    if (walker === undefined) return null;
    const { map } = this.ground;
    const at = map.nodes[node];
    if (at === undefined) return null;
    const { location, group } = walker;
    if (location.kind === 'edge') {
      const ends = edgeEnds(map, location.edge);
      if (ends === undefined) return null;
      const fromA = map.edges[location.edge]?.a === location.from_node;
      const p = roadPosition(ends.a, ends.b, fromA, location.progress);
      return { x: (p.x - at.x) * this.zoom, y: (p.y - at.y) * this.zoom };
    }
    const next = map.nodes[group.order?.path[0] ?? -1];
    if (next === undefined) return null;
    const far = Math.hypot(next.x - at.x, next.y - at.y);
    return { x: (next.x - at.x) / far, y: (next.y - at.y) / far };
  }

  /** The direction the attack comes from. */
  private roadAngle(id: number, road: number | null): number | null {
    const edge = road === null ? undefined : this.ground.map.edges[road];
    if (edge === undefined) return null;
    const at = this.ground.map.nodes[id];
    const far = this.ground.map.nodes[edge.a === id ? edge.b : edge.a];
    if (at === undefined || far === undefined) return null;
    return Math.atan2(far.y - at.y, far.x - at.x);
  }
}
