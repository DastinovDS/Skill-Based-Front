import type { RenderFrame } from '@client/net/interpolate.ts';
import type { EventMsg } from '@client/protocol.gen.ts';
import { ownerColor, sideColours } from '@client/render/style.ts';
import { FightView as LineUps, lineViews } from '../../fight-line-up/views/fightView.ts';
import { now } from '../now.ts';
import { StackView } from '../stackView.ts';

export * from '../../fight-line-up/views/fightView.ts';

type Blocks = (...args: unknown[]) => { x0: number; y0: number; x1: number; y1: number; w: number }[];

/** The line-ups of #1077 with the stacks of recruiting cities; a line-up keeps clear of a stack like of a name. */
export class FightView extends LineUps {
  private readonly stacks: StackView;
  private scale = 1;
  private density = 1;

  constructor(...args: ConstructorParameters<typeof LineUps>) {
    super(...args);
    const [map, layers, me, , , sprites, colours = sideColours(me)] = args;
    this.stacks = new StackView(layers, map, sprites, ownerColor(colours, 0));
    const lines = lineViews.last as unknown as { blocks: Blocks };
    const base = lines.blocks.bind(lines);
    lines.blocks = (...rest) => [...base(...rest), ...[...now.boxes.values()].map((b) => ({ x0: b.x0 - 4, y0: b.y0 - 4, x1: b.x1 + 4, y1: b.y1 + 4, w: 40 }))];
  }

  override setCameraScale(scale: number): void {
    super.setCameraScale(scale);
    if (scale > 0) this.scale = scale;
  }

  override setScreenResolution(resolution: number): void {
    super.setScreenResolution(resolution);
    this.density = resolution;
  }

  override update(frame: RenderFrame, events: readonly EventMsg[], roundTicks: number, reduced: boolean): void {
    this.stacks.update(this.scale, this.density, reduced);
    super.update(frame, events, roundTicks, reduced);
  }

  override destroy(): void {
    this.stacks.destroy();
    super.destroy();
  }
}
