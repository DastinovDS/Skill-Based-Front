import type { Point } from '@client/render/camera.ts';
import { IntentView as Base } from '../../fight-line-up/views/intentView.ts';
import { cap } from '../cap.ts';

export * from '../../fight-line-up/views/intentView.ts';

type DrawTarget = (at: Point, ring: number, toward: number, warn: boolean, clock: number, reduced: boolean, hair: number) => void;

/** The amber arc with chevrons at an own city goes (owner, 2026-12-29): the arrow of the plan says it all. */
export class IntentView extends Base {
  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const self = this as unknown as { drawTarget: DrawTarget };
    const base = self.drawTarget.bind(this);
    self.drawTarget = (at, ring, toward, warn, clock, reduced, hair) => {
      if (cap.v === 'T0' || !warn) base(at, ring, toward, warn, clock, reduced, hair);
    };
  }
}
