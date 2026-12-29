import { Container, Graphics } from 'pixi.js';
import type { MapFile, PlayerId } from '../protocol.gen.ts';
import { BEACON, beaconPulse } from './alertLayout.ts';
import type { MapLayers } from './layers.ts';
import { nodePoint } from './layout.ts';
import { reducedMotion } from './motion.ts';
import { PAPER, sideColours, type PlayerColours } from './style.ts';

/**
 * The beacon: the pulsing ring around the own capital in the first three seconds of a match (ui-style
 * U4). An overfull and a hungry place tell it themselves (`PlaceView`, ui-style 93).
 */
export class AlertView {
  private readonly beacon = new Graphics({ label: 'beacon' });
  private readonly root = new Container({ label: 'alerts' });

  constructor(
    private readonly map: MapFile,
    layers: MapLayers,
    private readonly me: PlayerId,
    private readonly radiusOf: (node: number) => number,
    /** The colours of the players by id (DEC-49); today's look by default. */
    private readonly colours: PlayerColours = sideColours(me),
  ) {
    this.root.addChild(this.beacon);
    layers.layer.effects.addChild(this.root);
  }

  /** The city to ring (or `null`) and the time for the pulse. */
  update(node: number | null, nowMs: number): void {
    const g = this.beacon;
    g.clear();
    const at = node === null ? undefined : nodePoint(this.map, node);
    if (node === null || at === undefined) return;
    const base = this.radiusOf(node) + BEACON.gap;
    const radius = base * (1 + BEACON.grow * beaconPulse(nowMs, reducedMotion()));
    g.circle(at.x, at.y, radius).stroke({ width: BEACON.width, color: this.colours[this.me] });
    g.circle(at.x, at.y, radius + BEACON.width + 1).stroke({
      width: BEACON.outerWidth,
      color: PAPER,
      alpha: 0.9,
    });
  }

  destroy(): void {
    this.root.destroy({ children: true });
  }
}
