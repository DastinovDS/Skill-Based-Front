import { OverlayView as Client } from 'real:overlayView';
import { here } from '../now.ts';

export * from 'real:overlayView';

/** The strokes round a selected or reachable place, as they are; they keep their way from the edge where it steps out. */
export class OverlayView extends Client {
  private zoom = 1;

  constructor(...args: ConstructorParameters<typeof Client>) {
    super(...args);
    const self = this as unknown as { radiusOf: (n: number) => number };
    const base = self.radiusOf;
    self.radiusOf = (n) => base(n) + (here.steps.get(n) ?? 0) / this.zoom;
  }

  override setCameraScale(scale: number): void {
    super.setCameraScale(scale);
    if (scale > 0) this.zoom = scale;
  }
}
