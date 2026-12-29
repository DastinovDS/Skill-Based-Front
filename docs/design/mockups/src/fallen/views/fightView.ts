import type { Container } from 'pixi.js';
import type { RenderFrame } from '@client/net/interpolate.ts';
import type { EventMsg } from '@client/protocol.gen.ts';
import { ownerColor, sideColours } from '@client/render/style.ts';
import { lineViews } from '../../fight-line-up/views/fightView.ts';
import type { LineView } from '../../fight-line-up/lineView.ts';
import { FightView as Base } from '../../recruit-at-city/views/fightView.ts';
import type { Box } from '../../fight-line-up/look.ts';
import type { Story } from '../../fight-line-up/story.ts';
import { dead } from '../dead.ts';
import { FallenView } from '../fallenView.ts';

export * from '../../recruit-at-city/views/fightView.ts';

/** The fights and the recruit stacks of the accepted looks, with the fallen on the ground under them. */
export class FightView extends Base {
  private readonly fallen: FallenView;
  private readonly over: Container;
  private zoomNow = 1;

  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const [, layers, me, , , sprites, colours = sideColours(me)] = args;
    this.over = layers.layer.effects;
    // The numbers and the plates with the losses go at every zoom (ui-style 88, 11 and 12).
    const old = this as unknown as { popLayer: Container; endLayer: Container };
    old.popLayer.renderable = old.endLayer.renderable = false;
    const lines = lineViews.last as LineView;
    this.fallen = new FallenView(layers, sprites, lines, [ownerColor(colours, 0), ownerColor(colours, 1)]);
    // Where the fallen lie from the hit on, the helmet does not break up first.
    const self = lines as unknown as { fall(...rest: unknown[]): void; blocks(s: Story, epoch: number): (Box & { w: number })[] };
    const base = self.fall.bind(lines);
    const blocks = self.blocks.bind(lines);
    self.blocks = (s, epoch) => [...blocks(s, epoch), ...this.fallen.before(s.epochs[epoch]?.t ?? s.start).map((b) => ({ ...b, w: 4 }))];
    self.fall = (...rest) => {
      if (dead.v === 'none' || dead.v === 'C') base(...rest);
    };
  }

  override setCameraScale(scale: number): void {
    super.setCameraScale(scale);
    if (scale > 0) this.zoomNow = scale;
  }

  override update(frame: RenderFrame, events: readonly EventMsg[], roundTicks: number, reduced: boolean): void {
    super.update(frame, events, roundTicks, reduced);
    // The flag of a capture goes (owner, 2026-12-29, ui-style 88); the flood of the land stays.
    for (const flag of this.over.getChildrenByLabel('capture-flag', true)) flag.renderable = false;
    this.fallen.update(this.zoomNow, reduced);
  }

  override destroy(): void {
    this.fallen.destroy();
    super.destroy();
  }
}
