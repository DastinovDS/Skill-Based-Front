import type { SnapshotMsg } from '@client/protocol.gen.ts';
import type { Container } from 'pixi.js';
import { FogView as Client } from 'real:fogView';
import { signs } from '../signs.ts';

export * from 'real:fogView';

/** The memory of the fog, as far as the sign is shown. */
export class FogView extends Client {
  override update(base: SnapshotMsg): void {
    super.update(base);
    const ghosts = (this as unknown as { nodeGhosts: ({ view: Container } | null)[] }).nodeGhosts;
    ghosts.forEach((g, id) => {
      if (g !== null) g.view.renderable = signs.show('memory', id) > 0.5;
    });
  }
}
