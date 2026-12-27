import type { MapFile, SnapshotMsg } from '@client/protocol.gen.ts';
import { ringRadius } from '@client/render/cityLayout.ts';
import { HatchTile } from '@client/render/engraving.ts';
import { ribbonShape, tailStart } from '@client/render/intentLayout.ts';
import { FINE_RING, RIBBON_ENGRAVED } from '@client/render/style.ts';
import { IntentView as Client } from 'real:intentView';
import { look } from '../look.ts';

export * from 'real:intentView';

/** The rules of the enemy's ribbon: today a hatch of its colour on the dark plate, in the variants the
 * whole body in its colour under thin dark rules (the same angle, the grammar of its land). */
const TODAY = { ...RIBBON_ENGRAVED.enemy };
const BRIGHT = { ...TODAY, pitch: 3, width: 2.35, alpha: 0.95 };

/** How far the ring of A stands outside the city's own ring, css px. */
export const RING_REACH = 13;

type WireIntent = SnapshotMsg['view']['intents'][number];
type Args = ConstructorParameters<typeof Client>;

/** The client's orders, with the enemy's planned order bright and, in A, clear of the battle ring. */
export class IntentView extends Client {
  constructor(...[map, layers, me, radiusOf, colours]: Args) {
    const zoom = { now: 1 };
    super(
      map,
      layers,
      me,
      (node) =>
        radiusOf(node) + (look.variant === 'A' && look.fighting.has(node) ? RING_REACH / zoom.now : 0),
      colours,
    );
    this.zoom = zoom;
    // In the variants the pieces stand over the orders: an arrow hid the group that walks along it.
    const world = layers.layer.intents.parent;
    if (look.variant !== 'T0' && world !== null)
      world.setChildIndex(layers.layer.intents, world.getChildIndex(layers.layer.groups));
    const rules = look.variant === 'T0' ? TODAY : BRIGHT;
    Object.assign(RIBBON_ENGRAVED.enemy, rules);
    const self = this as unknown as { enemyHatch: HatchTile };
    self.enemyHatch.destroy();
    self.enemyHatch = new HatchTile(rules);
    self.enemyHatch.update(1, 1);
  }

  private readonly zoom: { now: number };

  override setCameraScale(scale: number): void {
    this.zoom.now = scale;
    super.setCameraScale(scale);
  }

  override update(...args: Parameters<Client['update']>): void {
    look.threats = [];
    super.update(...args);
  }

  /** Notes where the point of a threat lies, so the pieces and the signs keep clear of it. */
  protected drawRibbon(intent: WireIntent, ...rest: unknown[]): string | null {
    const self = this as unknown as { map: MapFile; radiusOf: (node: number) => number };
    if (intent.owner !== 0 && intent.target !== null) {
      const from = self.map.nodes[intent.origin];
      const to = self.map.nodes[intent.target];
      if (from !== undefined && to !== undefined) {
        const radius = self.radiusOf(intent.origin);
        const gap = ringRadius(self.radiusOf(intent.target)) + FINE_RING.r2 + 3;
        const shape = ribbonShape(from, to, [], tailStart(from, to, radius), gap, this.zoom.now);
        const reach = gap + 75 / this.zoom.now;
        const axis = shape?.axis ?? [];
        for (let i = 1; i < axis.length; i++) {
          const p = axis[i - 1] as { x: number; y: number };
          const q = axis[i] as { x: number; y: number };
          const n = Math.ceil((Math.hypot(q.x - p.x, q.y - p.y) * this.zoom.now) / 8);
          for (let k = 0; k < n; k++) {
            const at = { x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n };
            if (Math.hypot(at.x - to.x, at.y - to.y) < reach) look.threats.push(at);
          }
        }
      }
    }
    const base = Client.prototype as unknown as {
      drawRibbon(intent: WireIntent, ...rest: unknown[]): string | null;
    };
    return base.drawRibbon.call(this, intent, ...rest);
  }
}
