import type { NodeView } from '@client/protocol.gen.ts';
import { ringRadius } from '@client/render/cityLayout.ts';
import type { Container } from 'pixi.js';
import { AlertView as Client } from 'real:alertView';
import { look } from '../look.ts';

export * from 'real:alertView';

type Place = (warning: { badge: Container }, node: NodeView, ...rest: unknown[]) => void;

/**
 * The warnings of a city (its amber ring, the seconds until a crowded city loses a unit). While the city
 * fights, the seconds move from its upper right to the side away from the line-up.
 */
export class AlertView extends Client {
  constructor(...args: ConstructorParameters<typeof Client>) {
    super(...args);
    const self = this as unknown as { place: Place; map: { nodes: { x: number; y: number }[] }; radiusOf: (n: number) => number };
    const base = self.place.bind(this);
    self.place = (warning, node, ...rest) => {
      base(warning, node, ...rest);
      const axis = look.axes.get(node.id);
      const at = self.map.nodes[node.id];
      if (axis === undefined || at === undefined || look.variant === 'T0') return;
      const left = Math.cos(axis) >= 0;
      const r = (ringRadius(self.radiusOf(node.id)) + 6) * Math.SQRT1_2;
      warning.badge.x = at.x + (left ? -r - warning.badge.width : r);
    };
  }
}
