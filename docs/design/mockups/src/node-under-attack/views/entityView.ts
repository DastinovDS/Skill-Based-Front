import { Container } from 'pixi.js';
import type { RenderFrame } from '@client/net/interpolate.ts';
import type { MapFile, PlayerId } from '@client/protocol.gen.ts';
import { symbolScale, type Point } from '@client/render/camera.ts';
import { ringRadius, vpBadgeAt } from '@client/render/cityLayout.ts';
import type { MapLayers } from '@client/render/layers.ts';
import { edgeEnds, fightPoint } from '@client/render/layout.ts';
import { captionKind, captionTop } from '@client/render/nameLayout.ts';
import { Token, type EntityKit } from '@client/render/shapes.ts';
import { EntityView as Client } from 'real:entityView';
import { look } from '../look.ts';

export * from 'real:entityView';

type Spot = Point & { readonly side: number; readonly scale: number };

interface Inside {
  readonly map: MapFile;
  readonly kit: EntityKit;
  readonly radiusOf: (node: number) => number;
  readonly cameraScale: number;
  readonly labelResolution: number;
  readonly groups: Map<string, { view: Container }>;
  spots: Map<string, Spot>;
  edgeSpots: Map<string, Spot>;
  standAt(node: number, owner: PlayerId, half: number, city: Point, marker: Point | undefined): Point | null;
}

/** Half the way between the two pieces of a fight on a road, world units at 100 %. */
const APART = 15;

/**
 * The client's pieces, with two changes in every variant:
 *
 * - An attacker whose gate lies over the title or the VP lozenge stands beside them: it goes round
 *   the ring to the nearest place where its helmet clears both.
 * - A fight on a road shows both pieces. The server leaves an enemy group in a fight out of the
 *   figures (`FightView` carries its numbers instead), so today only the own helmet stands there.
 */
export class EntityView extends Client {
  /** The pieces of the fights on roads: over the ribbons, which run along the same road. */
  private readonly met = new Container({ label: 'road-fights' });
  private readonly pairs: { own: Token; foe: Token }[] = [];
  private readonly foeAt = new Map<number, Point>();
  private readonly stage: MapLayers;

  constructor(...args: ConstructorParameters<typeof Client>) {
    super(...args);
    this.stage = args[1];
  }

  override update(frame: RenderFrame): void {
    super.update(frame);
    if (this.met.parent === null) this.stage.layer.effects.addChild(this.met);
    this.foeAt.clear();
    let used = 0;
    if (look.variant !== 'T0') {
      for (const fight of frame.base.view.fights) if (fight.edge !== null) used = this.meet(frame, fight, used);
    }
    // What a sign must not cover: every helmet on the map.
    look.pieces = this.helmets();
    this.pairs.forEach(({ own, foe }, i) => {
      if (i >= used) own.view.visible = foe.view.visible = false;
    });
  }

  private helmets(): Point[] {
    const inside = this as unknown as Record<'enemyLayer' | 'groupLayer', Container>;
    return [...inside.enemyLayer.children, ...inside.groupLayer.children, ...this.met.children]
      .filter((view) => view.visible && (view.x !== 0 || view.y !== 0))
      .map((view) => ({ x: view.x, y: view.y }));
  }

  /** Stands the two sides of a fight on a road apart, facing each other over the meeting point. */
  private meet(frame: RenderFrame, fight: RenderFrame['base']['view']['fights'][number], used: number): number {
    const self = this as unknown as Inside;
    const edge = fight.edge === null ? undefined : self.map.edges[fight.edge];
    const ends = fight.edge === null ? undefined : edgeEnds(self.map, fight.edge);
    const at = fightPoint(self.map, fight.node, fight.edge, fight.point);
    if (edge === undefined || ends === undefined || at === undefined) return used;
    const own = frame.groups.find((g) => fight.groups.includes(g.group.id));
    const fromA = own?.location.kind === 'edge' ? own.location.from_node === edge.a : true;
    const length = Math.hypot(ends.b.x - ends.a.x, ends.b.y - ends.a.y) || 1;
    const way = fromA ? 1 : -1;
    const ux = (way * (ends.b.x - ends.a.x)) / length;
    const uy = (way * (ends.b.y - ends.a.y)) / length;
    let pair = this.pairs[used];
    if (pair === undefined) {
      pair = { own: new Token(self.kit, self.labelResolution), foe: new Token(self.kit, self.labelResolution) };
      this.met.addChild(pair.foe.view, pair.own.view);
      this.pairs.push(pair);
    }
    const mine = frame.base.view.groups.filter((g) => fight.groups.includes(g.id));
    pair.foe.set({ owner: 1, counts: { units: fight.enemy_units, charged: fight.enemy_charged } });
    pair.own.set({
      owner: 0,
      counts: {
        units: mine.reduce((n, g) => n + g.units, 0),
        charged: mine.reduce((n, g) => n + g.charged, 0),
      },
    });
    const scale = symbolScale(pair.foe.side, self.cameraScale);
    const gap = APART * Math.max(1, scale);
    const stand = (token: Token, way: number): Point => {
      const spot = { x: at.x + way * ux * gap, y: at.y + way * uy * gap };
      token.setLabel(true);
      token.setScale(scale);
      token.view.position.set(spot.x, spot.y);
      token.view.visible = true;
      return spot;
    };
    this.foeAt.set(fight.edge as number, stand(pair.foe, 1));
    const here = stand(pair.own, -1);
    for (const id of fight.groups) {
      const entry = self.groups.get(id);
      const spot = self.spots.get(id);
      if (entry === undefined || spot === undefined) continue;
      entry.view.visible = false;
      const moved = { ...spot, ...here };
      self.spots.set(id, moved);
      self.edgeSpots.set(id, moved);
    }
    return used + 1;
  }

  override nearestOnEdge(edge: number, to: Point): Point | undefined {
    return this.foeAt.get(edge) ?? super.nearestOnEdge(edge, to);
  }

  protected standAt(
    node: number,
    owner: PlayerId,
    half: number,
    city: Point,
    marker: Point | undefined,
  ): Point | null {
    const inside = Object.getPrototypeOf(EntityView.prototype) as Inside;
    let at = inside.standAt.call(this, node, owner, half, city, marker);
    const self = this as unknown as Inside;
    if (at === null || look.variant === 'T0' || !look.fighting.has(node)) return at;
    const place = self.map.nodes[node];
    if (look.variant === 'A') {
      // The gate stands outside the battle ring.
      const d = Math.hypot(at.x - city.x, at.y - city.y) || 1;
      const far = (d + 13 / self.cameraScale) / d;
      at = { x: city.x + (at.x - city.x) * far, y: city.y + (at.y - city.y) * far };
    }
    if (place === undefined) return at;
    const k = 1 / self.cameraScale;
    const radius = self.radiusOf(node);
    // B: the own belt stands over the title, in the place of the store row.
    const belt = look.variant === 'B';
    const top = city.y + (belt ? ringRadius(radius) + 2 * k : captionTop(captionKind(place.kind), radius));
    const seen = look.nodes[node];
    const side = Math.max(place.name.length * 3.8 + 4, belt ? 36 : 0);
    const left = city.x - (side + (seen?.has_barracks === true ? 23 : 0)) * k;
    const right = city.x + (side + (seen?.factory === true ? 23 : 0)) * k;
    const prize = place.vp > 0 && place.kind !== 'province' ? vpBadgeAt(radius) : null;
    const near0 = Math.hypot(at.x - city.x, at.y - city.y);
    const from = Math.atan2(at.y - city.y, at.x - city.x);
    // How much of the helmet (world units) lies over the title, the point of a plan that comes in,
    // the VP lozenge; and how far it left its road.
    const cost = (a: number, r: number): number => {
      const x = city.x + r * Math.cos(a);
      const y = city.y + r * Math.sin(a);
      const dy = y + half * 0.9 - top;
      const dx = Math.min(x + half - left, right - (x - half));
      let sum = dy > 0 && dx > 0 ? 3 * Math.min(dx, dy) : 0;
      let near = Infinity;
      for (const p of look.threats) near = Math.min(near, Math.hypot(p.x - x, p.y - y));
      sum += 3 * Math.max(0, half + 11 * k - near);
      if (prize !== null) {
        const px = Math.abs(x - city.x - prize.x);
        const py = Math.abs(y - city.y - prize.y);
        sum += Math.max(0, Math.min(half + 9 - px, half + 9 - py, half * 1.7 + 12 - px - py));
      }
      return sum + 9 * Math.abs(a - from) + 0.25 * (r - near0);
    };
    // It says which road it came by, so it leaves that road by no more than 40 degrees.
    let best = { a: from, r: near0 };
    let least = cost(from, near0);
    for (let d = -0.7; d <= 0.7; d += 0.05)
      for (let far = 1; far < 1.6; far += 0.1) {
        const c = cost(from + d, near0 * far);
        if (c < least - 0.01) {
          least = c;
          best = { a: from + d, r: near0 * far };
        }
      }
    return { x: city.x + best.r * Math.cos(best.a), y: city.y + best.r * Math.sin(best.a) };
  }

  /** B: the two pieces of a fight are a little larger while it lasts. */
  override punch(punches: readonly { readonly at: Point; readonly scale: number }[]): void {
    super.punch([...punches, ...look.larger.map((at) => ({ at, scale: 1.16 }))]);
  }
}
