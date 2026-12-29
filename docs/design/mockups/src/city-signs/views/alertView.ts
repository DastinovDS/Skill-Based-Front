import type { NodeView } from '@client/protocol.gen.ts';
import { AlertView as Base } from '../../fight-line-up/views/alertView.ts';
import { here } from '../now.ts';
import { signs } from '../signs.ts';

export * from '../../fight-line-up/views/alertView.ts';

/** The warnings as they are today, without the grace after a capture (removed, #1100); they keep their way from the ring. */
export class AlertView extends Base {
  private zoom = 1;

  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const self = this as unknown as { radiusOf: (n: number) => number };
    const base = self.radiusOf;
    self.radiusOf = (n) => base(n) + (here.steps.get(n) ?? 0) / this.zoom;
  }

  override setCameraScale(scale: number): void {
    super.setCameraScale(scale);
    if (scale > 0) this.zoom = scale;
  }

  override update(nodes: readonly NodeView[], ...rest: [number, number | null, number]): void {
    const list = here.today
      ? nodes
      : nodes.map((n) => (n.grace_left === null && signs.show('alarms', n.id) > 0.5 ? n : { ...n, grace_left: null, ...(signs.show('alarms', n.id) > 0.5 ? {} : { attrition_in: null, starve_in: null }) }));
    super.update(list, ...rest);
  }
}
