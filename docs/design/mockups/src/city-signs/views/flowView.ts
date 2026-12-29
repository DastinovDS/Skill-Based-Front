import type { SnapshotMsg } from '@client/protocol.gen.ts';
import { FlowView as Client } from 'real:flowView';
import { signs } from '../signs.ts';

export * from 'real:flowView';

/** The marks of the places without charges, as far as the sign is shown. */
export class FlowView extends Client {
  private seen = -1;

  override update(base: SnapshotMsg | null): void {
    const self = this as unknown as { base: SnapshotMsg | null };
    if (this.seen !== signs.serial) self.base = null;
    this.seen = signs.serial;
    super.update(base);
  }

  protected draw(base: SnapshotMsg): void {
    const nodes = base.view.nodes.map((n) => (signs.show('empty', n.id) > 0.5 ? n : { ...n, warehouse: null }));
    const client = Client.prototype as unknown as { draw(base: SnapshotMsg): void };
    client.draw.call(this, { ...base, view: { ...base.view, nodes } });
  }
}
