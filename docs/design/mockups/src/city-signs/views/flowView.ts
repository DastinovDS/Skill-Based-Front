import type { SnapshotMsg } from '@client/protocol.gen.ts';
import { FlowView as Client } from 'real:flowView';
import { here } from '../now.ts';

export * from 'real:flowView';

/** Outside today's look the `!` of a place without charges is said by its store (`places.ts`). */
export class FlowView extends Client {
  override update(base: SnapshotMsg | null): void {
    super.update(here.today ? base : null);
  }
}
