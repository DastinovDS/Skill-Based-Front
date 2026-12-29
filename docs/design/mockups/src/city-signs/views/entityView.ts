import type { RenderFrame } from '@client/net/interpolate.ts';
import type { Container } from 'pixi.js';
import { EntityView as Base } from '../../fight-line-up/views/entityView.ts';
import { stackKey } from '@client/render/cityStacks.ts';
import { here } from '../now.ts';
import { signs } from '../signs.ts';

export * from '../../fight-line-up/views/entityView.ts';

interface Piece {
  badgeLayer: Container;
  label: Container;
  pill: Container;
}

/**
 * The pieces. Outside today's look the chevrons of the ground stand on the edge of the place, not on the
 * helmet. In look G the number of a helmet in a city stands at the foot of the city.
 */
export class EntityView extends Base {
  override update(frame: RenderFrame): void {
    super.update(frame);
    const self = this as unknown as { groups: Map<string, { token: Piece }>; enemyNodes: (Piece | null)[] };
    for (const g of frame.base.view.groups) if (g.location.kind === 'node') this.strip(self.groups.get(stackKey(g.location.node, 0))?.token, g.location.node);
    self.enemyNodes.forEach((token, id) => {
      this.strip(token ?? undefined, id);
    });
  }

  private strip(token: Piece | undefined, id: number): void {
    if (token === undefined) return;
    token.badgeLayer.alpha = here.today ? 1 : 0;
    const there = !here.today && here.look === 'G' ? 1 - signs.show('room', id) : 1;
    token.label.alpha = token.pill.alpha = there;
  }
}
