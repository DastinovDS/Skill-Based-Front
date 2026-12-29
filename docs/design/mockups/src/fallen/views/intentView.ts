import type { Point } from '@client/render/camera.ts';
import { IntentView as Base } from '../../fight-line-up/views/intentView.ts';

export * from '../../fight-line-up/views/intentView.ts';

type DrawTarget = (at: Point, ring: number, toward: number, warn: boolean, ...rest: unknown[]) => void;

/** The amber arc with chevrons at an own city under an enemy plan goes (owner, 2026-12-29, ui-style 88). */
export class IntentView extends Base {
  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const self = this as unknown as { drawTarget: DrawTarget };
    const base = self.drawTarget.bind(this);
    self.drawTarget = (at, ring, toward, warn, ...rest) => {
      if (!warn) base(at, ring, toward, warn, ...rest);
    };
  }
}
