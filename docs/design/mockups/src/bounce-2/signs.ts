/** The signs of a bounce of the second round (#1160): an arrow round the helmet that is thrown back. */
import { Container, Graphics } from 'pixi.js';
import type { RenderFrame } from '@client/net/interpolate.ts';
import type { MapScene } from '@client/render/mapScene.ts';
import { reducedMotion } from '@client/render/motion.ts';
import { nodePoint } from '@client/render/layout.ts';
import { playerColours, ownerColor, type ColourIds, type PlayerColours } from '@client/render/style.ts';
import { BounceSigns, chosen as first } from '../bounce-and-roads/bounce.ts';
import type { Extra } from '../bounce-and-roads/stage.ts';
import { Turns, type Turn } from '../bounce-and-roads/turns.ts';
import { here } from '../unit-number/now.ts';
import { LOOKS, type Look, type SignId } from './looks.ts';
import { Brush, type Frame } from './brush.ts';

export const chosen: { v: SignId } = { v: 'today' };

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));

interface Point {
  readonly x: number;
  readonly y: number;
}
interface Spot extends Point {
  readonly width: number;
  readonly alpha: number;
  readonly figure: boolean;
}
/** What the first round's signs read of the scene (private there). */
interface Shared {
  readonly in: {
    readonly me: 0 | 1;
    readonly map: Parameters<typeof nodePoint>[0];
    readonly source: { events(): Parameters<Turns['update']>[2] };
    readonly teller: { readonly now: number; readonly stories: Parameters<Turns['update']>[0] };
    readonly lines: {
      readonly places: { readonly zoom: number; origin(s: Turn['story']): Point; ringOf(s: Turn['story']): number; roadAngle(s: Turn['story'], edge: number): number };
    };
  };
  clear(turn: Turn, spots: readonly (readonly [number, number])[]): number;
  spotOf(turn: Turn): (Point & { width: number; alpha: number }) | null;
}

export class Signs implements Extra {
  private readonly old: BounceSigns;
  private readonly turns: Turns;
  private readonly shared: Shared;
  private readonly colours: PlayerColours;
  /** Under every helmet and plate, over the orders: no number is ever covered. */
  private readonly under = new Graphics({ label: 'bounce-under' });
  /** At the place, under the helmets of the line-ups. */
  private readonly ground = new Graphics({ label: 'bounce-place' });
  shown: { key: string; x: number; y: number }[] = [];

  constructor(scene: MapScene, ids: ColourIds) {
    this.old = new BounceSigns(scene, ids);
    this.shared = this.old as unknown as Shared;
    this.turns = new Turns(this.shared.in.map);
    this.colours = playerColours(this.shared.in.me, ids);
    const { layer } = scene.layers;
    const at = layer.groups.children.findIndex((c: Container) => ['enemy', 'figure-marks', 'packets', 'own-groups'].includes(c.label));
    layer.groups.addChildAt(this.under, Math.max(0, at));
    layer.fog.addChild(this.ground);
  }

  destroy(): void {
    this.old.destroy();
    for (const g of [this.under, this.ground]) if (!g.destroyed) g.destroy();
  }

  frame(scene: MapScene, frame: RenderFrame): void {
    // The number is B Two inks of #1156: it is measured once everything has its scale.
    here.zoom = scene.layers.world.scale.x;
    here.feet = new Set(
      frame.base.view.nodes
        .filter((n) => n.detail !== 'fog' && n.owner !== this.shared.in.me && n.seen !== null && n.seen.enemy_range !== null && n.seen.enemy_modes.length > 0)
        .map((n) => n.id),
    );
    for (const token of here.tokens) {
      token.fit();
      token.view.rotation = 0;
      const n = token.numberSprite();
      if (n !== null) n.rotation = 0;
    }

    first.v = chosen.v === 'C' ? 'C' : 'today';
    this.old.frame(scene, frame);
    const { teller, lines, source } = this.shared.in;
    const t = teller.now;
    this.turns.update(teller.stories, frame, source.events(), t);
    this.under.clear();
    this.ground.clear();
    this.shown = [];
    const look = LOOKS[chosen.v];
    if (look === undefined) return;
    const z = lines.places.zoom;
    this.under.scale.set(1 / z);
    this.ground.scale.set(1 / z);
    const drawn: Point[] = [];
    for (const turn of [...this.turns.list()].reverse()) {
      const start = turn.t;
      if (t < start) continue;
      this.draw(turn, look, t, start, drawn);
    }
  }

  /** The helmet drawn at `spot` tips over; its number stays upright. */
  private tip(spot: Point, z: number, by: number): void {
    for (const token of here.tokens) {
      if (token.view.destroyed || !token.view.visible) continue;
      const p = this.under.parent?.toLocal({ x: 0, y: 0 }, token.view);
      if (p === undefined || Math.hypot(p.x * z - spot.x, p.y * z - spot.y) > 3) continue;
      token.view.rotation = by;
      const n = token.numberSprite();
      if (n !== null) n.rotation = -by;
    }
  }

  private draw(turn: Turn, look: Look, t: number, start: number, drawn: Point[]): void {
    const { lines, map, me } = this.shared.in;
    const { places } = lines;
    const still = reducedMotion();
    const spot = this.shared.spotOf(turn) as Spot | null;
    if (spot === null) return;
    const left = 1 - clamp((t - turn.gone) / (still ? 0.01 : 3));
    const age = t - start;
    const out = look.until === null ? 1 : 1 - clamp((age - look.until) / (still ? 0.01 : 3));
    // At the edge of its own city it is home.
    const e = map.edges[turn.edge];
    const far = [e?.a, e?.b].filter((n) => n !== turn.node).map((n) => map.nodes[n ?? -1]);
    const to = far[0];
    const room =
      turn.node === null || to === undefined || to === null
        ? Infinity
        : Math.hypot(spot.x - to.x * places.zoom, spot.y - to.y * places.zoom) - places.ringOf(turn.story);
    const near = clamp((room - spot.width * look.reach) / 12);
    const alpha = left * out * spot.alpha * near;
    if (alpha <= 0) return;
    // Groups that walk over one another show one sign, on the first of them.
    if (drawn.some((d) => Math.hypot(d.x - spot.x, d.y - spot.y) < spot.width * 0.9)) return;
    drawn.push(spot);
    const k = clamp(places.zoom, 0.85, 1.5);
    const home = places.roadAngle(turn.story, turn.edge) + (turn.back ? Math.PI : 0);
    const o = places.origin(turn.story);
    const f: Frame = {
      x: spot.x,
      y: spot.y,
      w: spot.width,
      k,
      home,
      room,
      q: (from, ticks) => (still ? 1 : clamp((age - from) / ticks)),
      color: ownerColor(this.colours, turn.side),
      foe: turn.holder === null ? 0xece4d1 : ownerColor(this.colours, turn.holder),
      own: turn.side === me,
      city: { x: o.x, y: o.y, r: places.ringOf(turn.story) },
    };
    look.draw(new Brush(this.under, f, alpha), f, new Brush(this.ground, { k, x: o.x, y: o.y, home: this.shared.clear(turn, [[7, -7], [7, 0], [7, 7]]) }, alpha));
    if (look.tip !== undefined) this.tip(spot, places.zoom, look.tip * f.q(0, 2) * (Math.cos(home) > 0 ? 1 : -1) * alpha);
    this.shown.push({ key: turn.key, x: spot.x, y: spot.y });
  }
}

export const signs = (scene: MapScene, colours: ColourIds): Extra => new Signs(scene, colours);
