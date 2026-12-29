import type { RenderFrame } from '@client/net/interpolate.ts';
import type { Container } from 'pixi.js';
import { EntityView as Base } from '../../fight-line-up/views/entityView.ts';
import { stackKey } from '@client/render/cityStacks.ts';
import { signs } from '../signs.ts';

export * from '../../fight-line-up/views/entityView.ts';

interface Piece {
  badgeLayer: Container;
}

/** The pieces; the terrain chevrons on a helmet's shoulder come and go with their sign. */
export class EntityView extends Base {
  override update(frame: RenderFrame): void {
    super.update(frame);
    const self = this as unknown as { groups: Map<string, { token: Piece }>; enemyNodes: (Piece | null)[] };
    for (const g of frame.base.view.groups) {
      if (g.location.kind !== 'node') continue;
      this.fade(self.groups.get(stackKey(g.location.node, 0))?.token, g.location.node);
    }
    self.enemyNodes.forEach((token, id) => {
      this.fade(token ?? undefined, id);
    });
  }

  private fade(token: Piece | undefined, id: number): void {
    if (token !== undefined) token.badgeLayer.alpha = signs.show('terrain', id);
  }
}
