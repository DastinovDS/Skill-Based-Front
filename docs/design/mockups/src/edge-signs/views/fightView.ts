import type { RenderFrame } from '@client/net/interpolate.ts';
import type { EventMsg } from '@client/protocol.gen.ts';
import { ownerColor, sideColours } from '@client/render/style.ts';
import { look } from '../../fight-line-up/look.ts';
import { FightView as Base } from '../../city-signs/views/fightView.ts';
import { SignView } from '../../capital-danger/signView.ts';
import { screenNow } from '../../capital-danger/cap.ts';

export * from '../../city-signs/views/fightView.ts';

/** The fights, the recruit stacks and the cities of the recommended look, with the sign of the capital under them. */
export class FightView extends Base {
  private readonly sign: SignView;
  private pixels = 1;

  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const [, layers, me, , , , colours = sideColours(me)] = args;
    this.sign = new SignView(layers, ownerColor(colours, 0));
  }

  override setScreenResolution(resolution: number): void {
    super.setScreenResolution(resolution);
    this.pixels = resolution;
  }

  override update(frame: RenderFrame, events: readonly EventMsg[], roundTicks: number, reduced: boolean): void {
    super.update(frame, events, roundTicks, reduced);
    this.sign.update(look.tick, screenNow.size(), this.pixels);
  }

  override destroy(): void {
    this.sign.destroy();
    super.destroy();
  }
}
