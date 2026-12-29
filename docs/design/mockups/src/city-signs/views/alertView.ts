import type { NodeView } from '@client/protocol.gen.ts';
import { AlertView as Base } from '../../fight-line-up/views/alertView.ts';
import { here } from '../now.ts';

export * from '../../fight-line-up/views/alertView.ts';

/** Outside today's look the amber rings and the seconds are gone (#1100, 15 to 18): `places.ts` draws what replaces them. */
export class AlertView extends Base {
  override update(nodes: readonly NodeView[], ...rest: [number, number | null, number]): void {
    super.update(here.today ? nodes : nodes.map((n) => ({ ...n, attrition_in: null, grace_left: null, starve_in: null })), ...rest);
  }
}
