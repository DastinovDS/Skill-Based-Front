import type { Point } from '@client/render/camera.ts';
import { IntentView as Base } from '../../fight-line-up/views/intentView.ts';
import { here } from '../now.ts';

export * from '../../fight-line-up/views/intentView.ts';

type DrawTarget = (at: Point, ring: number, toward: number, warn: boolean, ...rest: unknown[]) => void;

/** The amber arc with chevrons at an own city goes (#1100): the arrow of the plan says it all. */
export class IntentView extends Base {
  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const self = this as unknown as { drawTarget: DrawTarget };
    const base = self.drawTarget.bind(this);
    self.drawTarget = (at, ring, toward, warn, ...rest) => {
      if (here.today || !warn) base(at, ring, toward, warn, ...rest);
    };
  }
}
