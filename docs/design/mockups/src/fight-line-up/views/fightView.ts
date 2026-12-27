import type { RenderFrame } from '@client/net/interpolate.ts';
import type { EventMsg, MapFile, PlayerId } from '@client/protocol.gen.ts';
import type { SpriteCache } from '@client/render/bake.ts';
import type { MapLayers } from '@client/render/layers.ts';
import type { PlayerColours } from '@client/render/style.ts';
import { FightView as Client } from 'real:fightView';
import { LineView } from '../lineView.ts';
import { look } from '../look.ts';
import { nameViews } from './nameView.ts';
import { ownerColor, sideColours } from '@client/render/style.ts';

export * from 'real:fightView';

/**
 * The client's fight view with its plate taken off in the variants: from close up and at the normal
 * zoom the line-ups stand for the fight; from far out only the plate and the result rows are gone, the
 * shots between the two helmets and the lost units stay as they are.
 */
export class FightView extends Client {
  private readonly lines: LineView;
  private zoom = 1;
  private res = 1;

  constructor(
    map: MapFile,
    layers: MapLayers,
    me: PlayerId,
    resolution: number,
    radiusOf: (node: number) => number,
    sprites: SpriteCache,
    colours: PlayerColours = sideColours(me),
  ) {
    super(map, layers, me, resolution, radiusOf, sprites, colours);
    this.lines = new LineView(layers.layer.effects, map, sprites, radiusOf, [ownerColor(colours, 0), ownerColor(colours, 1)]);
    lineViews.last = this.lines;
  }

  override setCameraScale(scale: number): void {
    super.setCameraScale(scale);
    if (scale > 0) this.zoom = scale;
  }

  override setScreenResolution(resolution: number): void {
    super.setScreenResolution(resolution);
    this.res = resolution;
  }

  override update(frame: RenderFrame, events: readonly EventMsg[], roundTicks: number, reduced: boolean): void {
    super.update(frame, events, roundTicks, reduced);
    const plate = this as unknown as Record<'arenaLayer' | 'endLayer', { visible: boolean }>;
    plate.arenaLayer.visible = plate.endLayer.visible = look.variant === 'T0';
    nameViews.last?.animate();
    this.lines.update(this.zoom, this.res, reduced);
  }

  override destroy(): void {
    this.lines.destroy();
    super.destroy();
  }
}

/** The view of the scene shown, for the counts of the page's scripts. */
export const lineViews: { last: LineView | null } = { last: null };
