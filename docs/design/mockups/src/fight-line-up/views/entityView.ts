import { Container } from 'pixi.js';
import type { RenderFrame } from '@client/net/interpolate.ts';
import type { MapFile } from '@client/protocol.gen.ts';
import { symbolScale, type Point } from '@client/render/camera.ts';
import type { MapLayers } from '@client/render/layers.ts';
import { edgeEnds, fightPoint } from '@client/render/layout.ts';
import { Token, type EntityKit } from '@client/render/shapes.ts';
import { EntityView as Client } from 'real:entityView';
import { look } from '../look.ts';

export * from 'real:entityView';

type Spot = Point & { readonly side: number; readonly scale: number };

interface Inside {
  readonly map: MapFile;
  readonly kit: EntityKit;
  readonly cameraScale: number;
  readonly labelResolution: number;
  readonly groups: Map<string, { view: Container }>;
  spots: Map<string, Spot>;
  edgeSpots: Map<string, Spot>;
}

/** Half the way between the two pieces of a fight on a road, world units at 100 %. */
const APART = 15;

/**
 * The client's pieces; from far out a fight on a road shows both of them. The server leaves an enemy
 * group in a fight out of the figures (`FightView` carries its numbers instead), so today only the own
 * helmet stands there. Closer the line-ups stand for the pieces, and the frame has none of them.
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
    this.pairs.forEach(({ own, foe }, i) => {
      if (i >= used) own.view.visible = foe.view.visible = false;
    });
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
}
