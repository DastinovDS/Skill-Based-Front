import { Container, Graphics } from 'pixi.js';
import type { MapFile } from '../protocol.gen.ts';
import type { BakedSprite, SpriteCache } from './bake.ts';
import { bounceSpec, inkBounce } from './bakedShapes.ts';
import {
  bounceAir,
  bounceClear,
  bouncePoint,
  bounceRadius,
  bounceRoom,
  bounceScale,
  bounceShape,
  bounceStrength,
  bounceTrace,
  higherSide,
  type PlaceBeside,
  type PlaceBoxes,
  type Way,
} from './bounceLayout.ts';
import type { Bounce } from './bounceTurns.ts';
import type { Point } from './camera.ts';
import type { Helm } from './lineStory.ts';
import { AWAY } from './lineTeller.ts';
import { hairFloor } from './engraving.ts';
import { BOUNCE, type PlayerColours } from './style.ts';

/** Where a helmet is drawn, world units, and how much of it shows. */
type Spot = Point & { readonly width: number; readonly alpha: number };

/** What the signs read of the rest of the map. */
export interface BounceWorld {
  readonly map: MapFile;
  /** The helmet of an ending as the line-ups draw it, and the piece of the map that takes over from it. */
  helmSpot(helm: Helm): Spot | null;
  /** Too far out for a line-up of units: its helmets wait at the edge of the city itself. */
  readonly far: boolean;
  onRoad(id: string): Spot | null;
  /** The edge of a place and what stands round it, but for its name (which lies over the sign), px. */
  placeBoxes(node: number): PlaceBoxes;
  /** The same as the room the place keeps for its signs, whatever shows there now. */
  placeRoom(node: number): PlaceBoxes;
}

interface Sign {
  readonly root: Container;
  readonly sprite: BakedSprite;
  /** The arrow while it grows; none once it stands. */
  growing: Graphics | null;
  /** When it began, ticks; `null`: its helmet has not stepped clear of the city yet. */
  began: number | null;
  /** The side of the road the arrow runs over, and what is left of the road when it is clearest and gone, px. */
  up: 1 | -1;
  from: number;
  to: number;
  /** The zoom and the width these are for. */
  plan: string;
  /** When it was drawn last, and how strong. */
  last: number;
  alpha: number;
}

/** A sign met this long after its turn is there already (a seek, a reconnect), ticks. */
const LATE = 2;
/** Over this last part of the way home at the latest a sign goes with the place of its helmet, a share of the way. */
const HOME = 0.25;
/** A sign whose helmet goes out of sight or into another fight goes with it, ticks. */
const GO = 3;
/** Nothing further than this from the middle of a helmet can touch its sign, px. */
const NEAR = 180;
/** The lower side of a road is taken when the sign stands clear on so much more of the way there. */
const LOWER = 0.1;

/** From `p` to the stretch between `a` and `b`. */
function distanceTo(p: Point, a: Point, b: Point): number {
  const [x, y] = [b.x - a.x, b.y - a.y];
  const along = clamp(((p.x - a.x) * x + (p.y - a.y) * y) / Math.max(1e-9, x * x + y * y));
  return Math.hypot(p.x - a.x - x * along, p.y - a.y - y * along);
}

const clamp = (x: number): number => Math.min(1, Math.max(0, x));

/**
 * The signs of a bounce (#1160, ui-style 98.3): the arrow round the helmet of a group that was thrown back,
 * under every name and helmet, fading all the way home. A finished sign is one baked sprite; only the 0.6 s
 * in which it grows are drawn anew each frame.
 */
export class BounceView {
  private readonly layer = new Container({ label: 'bounces', eventMode: 'none' });
  private readonly signs = new Map<Bounce['helm'], Sign>();

  constructor(
    parent: Container,
    private readonly world: BounceWorld,
    private readonly cache: SpriteCache,
    private readonly colours: PlayerColours,
  ) {
    parent.addChildAt(this.layer, 0);
  }

  destroy(): void {
    this.layer.destroy({ children: true });
    this.signs.clear();
  }

  /** After the helmets have their places: `t` is the clock of the stories, `zoom` CSS px per world unit. */
  update(
    bounces: readonly Bounce[],
    t: number,
    zoom: number,
    resolution: number,
    still: boolean,
  ): void {
    if (bounces.length === 0 && this.signs.size === 0) return;
    this.layer.scale.set(1 / zoom);
    const drawn: (Point & { readonly w: number })[] = [];
    // Groups that walk over one another show one sign, that of the latest fight.
    for (const bounce of [...bounces].reverse()) {
      const spot = this.world.helmSpot(bounce.helm) ?? this.world.onRoad(bounce.id);
      if (spot === null) continue;
      const at = { x: spot.x * zoom, y: spot.y * zoom, w: spot.width * zoom };
      const covered = drawn.some((d) => Math.hypot(d.x - at.x, d.y - at.y) < at.w * 0.9);
      if (!covered) drawn.push(at);
      this.draw(bounce, at, covered ? 0 : spot.alpha, t, zoom, resolution, still);
    }
    for (const [helm, sign] of this.signs) {
      if (sign.last === t) continue;
      const left = still || t < sign.last ? 0 : 1 - (t - sign.last) / GO;
      sign.root.alpha = sign.alpha * Math.max(0, left);
      if (left > 0) continue;
      sign.root.destroy({ children: true });
      this.signs.delete(helm);
    }
  }

  private draw(
    bounce: Bounce,
    at: Point & { readonly w: number },
    shown: number,
    t: number,
    zoom: number,
    resolution: number,
    still: boolean,
  ): void {
    const { map } = this.world;
    const road = map.edges[bounce.road];
    const [a, b] = [map.nodes[road?.a ?? -1], map.nodes[road?.b ?? -1]];
    if (a === undefined || b === undefined) return;
    const [from, to] = bounce.homeB ? [a, b] : [b, a];
    const length = Math.hypot(to.x - from.x, to.y - from.y) * zoom;
    const home = Math.atan2(to.y - from.y, to.x - from.x);
    const k = bounceScale(zoom);
    const width = at.w / k;
    const sign = this.signs.get(bounce.helm) ?? this.open(bounce, t);
    const plan = `${String(zoom)}:${width.toFixed(1)}`;
    if (sign.plan !== plan) {
      sign.plan = plan;
      const start = { x: from.x * zoom, y: from.y * zoom };
      this.planWay(
        sign,
        from.id,
        { start, home, length },
        (bounce.from / 1000) * length,
        width,
        zoom,
      );
    }
    const air = (boxes: (node: number) => PlaceBoxes): number =>
      this.air(boxes, at, from.id, home, sign.up, width, k, zoom);
    const room = bounceRoom(air((id) => this.world.placeBoxes(id)));
    // The helmet of the line-up may be ahead of its group, on the shortest roads as good as home already.
    const toGo = (to.x * zoom - at.x) * Math.cos(home) + (to.y * zoom - at.y) * Math.sin(home);
    // It begins once the helmet has stepped clear of the city and of the signs that may still come there.
    if (sign.began === null && room >= 1)
      if (bounceRoom(air((id) => this.world.placeRoom(id))) >= 1) sign.began = t;
    const age = sign.began === null ? -1 : still ? Infinity : t - sign.began;
    const growing = age < BOUNCE.grow.ticks;
    const strength = Math.min(
      bounceStrength(sign.from, (bounce.left / 1000) * length, sign.to),
      (toGo - sign.to) / Math.max(1, HOME * (sign.from - sign.to)),
    );
    sign.last = t;
    // The helmet swings from the line-up onto its road as the sign grows: that is no reason to go.
    sign.alpha = age < 0 ? 0 : clamp(strength * shown * (growing && room > 0 ? 1 : room));
    sign.root.visible = sign.alpha > 0;
    if (!sign.root.visible) return;
    sign.root.alpha = sign.alpha;
    sign.root.position.set(at.x, at.y);
    sign.root.rotation = home;
    const color = this.colours[bounce.side];
    const hair = hairFloor(1, resolution) / k;
    this.grow(sign, growing ? age : null, width, color, hair);
    const whole = Math.max(1, Math.round(width));
    // The ring keeps its distance from the brim: only the rest of the rounding is scaled.
    const fit = growing ? k : (k * bounceRadius(width)) / bounceRadius(whole);
    sign.root.scale.set(fit, fit * sign.up);
    sign.sprite.visible = !growing;
    if (!growing) sign.sprite.set(bounceSpec(whole, color, hair));
  }

  private open(bounce: Bounce, t: number): Sign {
    const root = this.layer.addChild(new Container({ visible: false }));
    const sprite = root.addChild(this.cache.sprite());
    const sign: Sign = {
      root,
      sprite,
      growing: null,
      began: t - bounce.t > LATE ? -Infinity : null,
      up: 1,
      from: 0,
      to: 0,
      plan: '',
      last: t,
      alpha: 0,
    };
    this.signs.set(bounce.helm, sign);
    return sign;
  }

  /** The arrow on its way round, `age` ticks old; `null`: it stands, the baked one shows. */
  private grow(sign: Sign, age: number | null, width: number, color: number, hair: number): void {
    if (age === null) {
      sign.growing?.destroy();
      sign.growing = null;
      return;
    }
    const g = (sign.growing ??= sign.root.addChild(new Graphics()));
    g.clear();
    const shape = bounceShape(bounceRadius(width), age);
    if (shape !== null) inkBounce(g, shape, color, hair);
  }

  /**
   * The higher side of the road, unless the sign stands clear on more of the way on the other one; and where it is
   * clearest and gone: where its helmet has stepped clear of the city, and where it would touch the one it
   * goes home to. Only by the map, the zoom and the helmet, so a seek finds the same.
   */
  private planWay(
    sign: Sign,
    city: number,
    way: Way,
    turned: number,
    width: number,
    zoom: number,
  ): void {
    const { nodes } = this.world.map;
    const k = bounceScale(zoom);
    const end = {
      x: way.start.x + Math.cos(way.home) * way.length,
      y: way.start.y + Math.sin(way.home) * way.length,
    };
    const beside = nodes.flatMap(({ id, x, y }): PlaceBeside[] => {
      const at = { x: x * zoom, y: y * zoom };
      return distanceTo(at, way.start, end) < NEAR
        ? [{ ...at, ...this.world.placeRoom(id), struck: id === city }]
        : [];
    });
    const high = higherSide(way.home);
    const low = high === 1 ? -1 : 1;
    const [above, below] = [high, low].map((up) =>
      bounceClear(way, beside, width, up as 1 | -1, k),
    );
    const lower = (below?.share ?? 0) > (above?.share ?? 0) + LOWER;
    const clear = (lower ? below : above) ?? null;
    sign.up = lower ? low : high;
    // Near enough, the helmet of the line-up waits clear of the city: there the sign begins with the turn.
    const waits = !this.world.far && AWAY * zoom >= way.length - (clear?.from ?? 0);
    sign.from = clear === null ? 0 : waits ? turned : Math.min(turned, clear.from);
    sign.to = clear?.to ?? 0;
  }

  /** Px of air between the sign at `at` and the nearest store, figure, laurel or edge of a place. */
  private air(
    boxes: (node: number) => PlaceBoxes,
    at: Point,
    city: number,
    home: number,
    up: number,
    width: number,
    k: number,
    zoom: number,
  ): number {
    const { points, half } = bounceTrace(width);
    let least = Infinity;
    for (const { id, x, y } of this.world.map.nodes) {
      const o = { x: at.x - x * zoom, y: at.y - y * zoom };
      if (Math.abs(o.x) > NEAR || Math.abs(o.y) > NEAR) continue;
      const marks = points.map((p) => bouncePoint(p, o, home, up, k));
      least = Math.min(least, bounceAir(marks, half * k, { ...boxes(id), struck: id === city }));
    }
    return least;
  }
}
