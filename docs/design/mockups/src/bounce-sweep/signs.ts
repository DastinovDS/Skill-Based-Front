/** Sweep on the helmet that was thrown back: where it is, how long it rests, what it gives way to. */
import { Container, Graphics } from 'pixi.js';
import type { RenderFrame } from '@client/net/interpolate.ts';
import { hairFloor } from '@client/render/engraving.ts';
import { FIGURE } from '@client/render/figureLayout.ts';
import { nodePoint } from '@client/render/layout.ts';
import type { Box } from '@client/render/lineWait.ts';
import type { MapScene } from '@client/render/mapScene.ts';
import { reducedMotion } from '@client/render/motion.ts';
import { ownerColor, playerColours, type ColourIds, type PlayerColours } from '@client/render/style.ts';
import { BounceSigns, chosen as first } from '../bounce-and-roads/bounce.ts';
import type { Extra } from '../bounce-and-roads/stage.ts';
import { Turns, type Turn } from '../bounce-and-roads/turns.ts';
import { Brush } from '../bounce-2/brush.ts';
import { here } from '../unit-number/now.ts';
import { LOOKS, type Look, type Place } from './looks.ts';

/** `rest`: how long the sign stays, ticks; `null`: until the group is home. */
export const chosen: { v: string; rest: number | null } = { v: 'today', rest: 50 };

const clamp = (x: number, a = 0, b = 1): number => Math.min(b, Math.max(a, x));
interface Point {
  readonly x: number;
  readonly y: number;
}
interface Spot extends Point {
  readonly width: number;
  readonly alpha: number;
}
/** What the signs read of the scene (private there). */
interface Shared {
  readonly in: {
    readonly me: 0 | 1;
    readonly map: Parameters<typeof nodePoint>[0];
    readonly source: { events(): Parameters<Turns['update']>[2] };
    readonly teller: { readonly now: number; readonly stories: Parameters<Turns['update']>[0] };
    readonly lines: { readonly places: { readonly zoom: number; origin(s: Turn['story']): Point; ringOf(s: Turn['story']): number; roadAngle(s: Turn['story'], edge: number): number } };
    readonly cities: { signBoxes(id: number): Box[]; nameBox(id: number): Box | null; radiusOf(id: number): number };
    readonly stacks: { boxesOf(id: number): readonly Box[] };
    readonly entities: { readonly figures: { readonly figures: ReadonlyMap<string, { readonly edge: number; readonly view: Container; readonly head: Graphics }> } };
  };
  spotOf(turn: Turn): Spot | null;
}
/**
 * The air a sign keeps from a store, a figure or a laurel, px: less, and it fades. The names and the
 * helmets lie over it. The edge of a place is a double line with air inside: the sign may touch it, `edge` deep.
 */
const AIR = { none: 0, full: 1.5, edge: 6 };

export class Signs implements Extra {
  private readonly old: BounceSigns;
  private readonly turns: Turns;
  private readonly shared: Shared;
  private readonly colours: PlayerColours;
  /** Which side of its road the way home lies on: chosen once a turn. */
  private readonly sides = new Map<string, 1 | -1>();
  /** When the sign of a turn begins: its helmet has stepped clear of the city, its name and its signs. */
  private readonly begun = new Map<string, number>();
  /** Under every name, helmet and plate. */
  private readonly under = new Graphics({ label: 'bounce-under' });
  /** For the frames and the checks: the signs of the last frame, and every helmet on its way home, px of the map. */
  shown: { key: string; air: number; alpha: number }[] = [];
  homeward: { key: string; node: number | null; x: number; y: number; since: number }[] = [];

  constructor(scene: MapScene, ids: ColourIds) {
    this.old = new BounceSigns(scene, ids);
    this.shared = this.old as unknown as Shared;
    this.turns = new Turns(this.shared.in.map);
    this.colours = playerColours(this.shared.in.me, ids);
    const { layer } = scene.layers;
    const at = layer.groups.children.findIndex((c: Container) => c.label === 'node-names');
    layer.groups.addChildAt(this.under, Math.max(0, at));
  }

  destroy(): void {
    this.old.destroy();
    if (!this.under.destroyed) this.under.destroy();
  }

  frame(scene: MapScene, frame: RenderFrame): void {
    const { me, teller, lines, source } = this.shared.in;
    // The number is B Two inks of #1156: it is measured once everything has its scale.
    here.zoom = scene.layers.world.scale.x;
    here.feet = new Set(
      frame.base.view.nodes
        .filter((n) => n.detail !== 'fog' && n.owner !== me && n.seen !== null && n.seen.enemy_range !== null && n.seen.enemy_modes.length > 0)
        .map((n) => n.id),
    );
    for (const token of here.tokens) token.fit();
    first.v = 'today';
    this.old.frame(scene, frame);
    this.pointers();
    this.turns.update(teller.stories, frame, source.events(), teller.now);
    this.under.clear();
    this.shown = [];
    this.homeward = this.turns.list().flatMap((turn) => {
      const at = teller.now < turn.t || turn.gone !== Infinity ? null : this.shared.spotOf(turn);
      return at === null ? [] : [{ key: turn.key, node: turn.node, x: at.x, y: at.y, since: teller.now - turn.t }];
    });
    const look = LOOKS[chosen.v];
    if (look === undefined) return;
    this.under.scale.set(1 / lines.places.zoom);
    const drawn: Point[] = [];
    for (const turn of [...this.turns.list()].reverse()) if (teller.now >= turn.t) this.draw(turn, look, teller.now, drawn);
  }

  /** The pointer of an enemy helmet is gone before it touches a city. */
  private pointers(): void {
    const { map, cities, entities, lines } = this.shared.in;
    const z = lines.places.zoom;
    for (const f of entities.figures.figures.values()) {
      const e = map.edges[f.edge];
      if (e === undefined) continue;
      const push = (FIGURE.head.tip + 9) * f.view.scale.x;
      const tip = { x: f.view.x + Math.cos(f.head.rotation) * push, y: f.view.y + Math.sin(f.head.rotation) * push };
      const air = Math.min(...[e.a, e.b].map((n) => {
        const at = nodePoint(map, n);
        return at === undefined ? Infinity : (Math.hypot(tip.x - at.x, tip.y - at.y) - cities.radiusOf(n) - 8) * z;
      }));
      f.head.alpha = Math.min(f.head.alpha, clamp(air / 10));
    }
  }

  /** Px of air between a sign and the nearest name, store, figure, laurel or other city. */
  private air(turn: Turn, look: Look, f: Place, side: 1 | -1): number {
    const { map, cities, stacks, lines } = this.shared.in;
    const z = lines.places.zoom;
    const brush = new Brush(this.under, f, 1, side);
    const { points, half } = look.trace(f);
    const marks = points.map((p) => brush.at(p));
    let least = Infinity;
    // Every place of the map: with all of it in view a sign may reach a third city.
    for (const node of map.nodes) {
      const [x, y] = [node.x * z, node.y * z];
      if (Math.abs(x - f.x) > 260 || Math.abs(y - f.y) > 260) continue;
      // The first box is the square round the edge of the place: the edge itself is a circle.
      const [edge, ...signsOf] = cities.signBoxes(node.id);
      const name = cities.nameBox(node.id);
      // The name is the last of the boxes.
      const boxes = [...signsOf.slice(0, name === null ? undefined : -1), ...stacks.boxesOf(node.id)];
      for (const p of marks) {
        if (edge !== undefined) least = Math.min(least, Math.hypot(p.x - x, p.y - y) - edge.x1 + AIR.edge);
        for (const b of boxes) {
          const dx = Math.max(b.x0 + x - p.x, p.x - b.x1 - x);
          const dy = Math.max(b.y0 + y - p.y, p.y - b.y1 - y);
          least = Math.min(least, dx > 0 && dy > 0 ? Math.hypot(dx, dy) : Math.max(dx, dy));
        }
      }
    }
    return least - half;
  }

  private draw(turn: Turn, look: Look, t: number, drawn: Point[]): void {
    const { lines, map, me } = this.shared.in;
    const { places } = lines;
    const still = reducedMotion();
    const spot = this.shared.spotOf(turn);
    if (spot === null) return;
    const left = 1 - clamp((t - turn.gone) / (still ? 0.01 : 3));
    const e = map.edges[turn.edge];
    const to = [e?.a, e?.b].filter((n) => n !== turn.node).map((n) => map.nodes[n ?? -1])[0];
    const room = turn.node === null || to === undefined ? Infinity : Math.hypot(spot.x - to.x * places.zoom, spot.y - to.y * places.zoom) - places.ringOf(turn.story);
    const k = clamp(places.zoom, 0.8, 1.5);
    const home = places.roadAngle(turn.story, turn.edge) + (turn.back ? Math.PI : 0);
    const o = places.origin(turn.story);
    const whole: Place = {
      x: spot.x,
      y: spot.y,
      w: spot.width,
      k,
      home,
      room,
      q: () => 1,
      color: ownerColor(this.colours, turn.side),
      foe: turn.holder === null ? 0xece4d1 : ownerColor(this.colours, turn.holder),
      own: turn.side === me,
      city: { x: o.x, y: o.y, r: places.ringOf(turn.story) },
      hair: hairFloor(1, window.devicePixelRatio) / k,
    };
    let near = clamp((room - spot.width * 0.55) / 12);
    let side: 1 | -1 = 1;
    if (chosen.v !== 'old') {
      const free = (g: Place, s: 1 | -1): number => clamp((this.air(turn, look, g, s) - AIR.none) / (AIR.full - AIR.none));
      const id = `${chosen.v}/${String(Math.round(places.zoom * 20))}/${turn.key}`;
      const known = this.sides.get(id);
      if (known === undefined) {
        // The higher side, unless the sign would show for longer on the other one.
        const end = Math.min(room, 200);
        const way = Array.from({ length: 12 }, (_, i) => ({ ...whole, x: whole.x + (Math.cos(home) * end * i) / 12, y: whole.y + (Math.sin(home) * end * i) / 12 }));
        const [high = 0, low = 0] = ([1, -1] as const).map((s) => way.reduce((sum, g) => sum + free(g, s), 0));
        side = low > high + (high < 6 ? 0.5 : 3) ? -1 : 1;
        this.sides.set(id, side);
      } else side = known;
      near = free(whole, side);
    }
    // Round two began in the moment of the turn.
    const key = `${chosen.v}/${turn.key}`;
    if (!this.begun.has(key) && (chosen.v === 'old' || near >= 1)) this.begun.set(key, chosen.v === 'old' ? turn.t : t);
    const start = this.begun.get(key);
    if (start === undefined) return;
    const age = t - start;
    const out = chosen.rest === null ? 1 : 1 - clamp((age - chosen.rest) / (still ? 0.01 : 3));
    const f: Place = { ...whole, q: (from, ticks) => (still ? 1 : clamp((age - from) / ticks)) };
    // The helmet swings from the line-up onto its road as the sign grows: it does not blink for a near miss.
    if (chosen.v !== 'old' && age < 6 && near > 0) near = 1;
    const alpha = left * out * spot.alpha * near;
    if (alpha <= 0) return;
    // Groups that walk over one another show one sign, on the first of them.
    if (drawn.some((d) => Math.hypot(d.x - spot.x, d.y - spot.y) < spot.width * 0.9)) return;
    drawn.push(spot);
    look.draw(new Brush(this.under, f, alpha, side), f);
    this.shown.push({ key: turn.key, air: this.air(turn, look, f, side), alpha });
  }
}

export const signs = (scene: MapScene, colours: ColourIds): Extra => new Signs(scene, colours);
