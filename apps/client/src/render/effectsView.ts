import { Container, Graphics } from 'pixi.js';
import type { PlayerId } from '../protocol.gen.ts';
import { cityLight } from './captureLayout.ts';
import type { Flood } from './mapView.ts';
import type { MapLayers } from './layers.ts';
import { ringRadius } from './cityLayout.ts';
import { CAPTURE, CASING, ownerColor, sideColours, type PlayerColours } from './style.ts';

/**
 * The effect of a capture on the map (ui-style 9.9, U8): the ring leaving a captured city (#819; the
 * new owner's band floods the area in `MapView`), Engraved: no glow, a coloured line on a dark casing.
 * The flag over the city and the chevrons of a bounce going home were removed (#1100). The fights are
 * `LineView`'s. With "less motion" the ring is left out.
 *
 * `update` runs every frame; the ring runs on the flood's own clock, so a paused or frozen scene
 * shows it in the state of that moment. `destroy()` releases everything.
 */
export class EffectsView {
  private readonly layer = new Container({ label: 'effects' });
  /** The ring leaving a captured city (#819, Engraved #856). */
  private readonly rings = new Graphics({ label: 'capture-rings' });
  private ringsDrawn = false;
  private cameraScale = 1;

  constructor(
    layers: MapLayers,
    me: PlayerId,
    /** Radius of a city now (`CityView.radiusOf`). */
    private readonly radiusOf: (node: number) => number,
    /** The colours of the players by id (DEC-49); today's look by default. */
    private readonly colours: PlayerColours = sideColours(me),
  ) {
    this.layer.addChild(this.rings);
    layers.layer.effects.addChild(this.layer);
  }

  /** Camera scale (CSS px per world unit): the ring keeps its size on screen from far out. */
  setCameraScale(scale: number): void {
    if (scale > 0) this.cameraScale = scale;
  }

  /** `floods`: the captures under way (`MapView.captures`), their light at the city. */
  update(floods: readonly Flood[]): void {
    // Effects keep their size on the screen when the map is zoomed out; zoomed in they grow with it.
    this.captureRings(floods, Math.max(1, 1 / this.cameraScale));
  }

  destroy(): void {
    this.layer.destroy({ children: true });
  }

  /**
   * The ring that leaves a captured city (#819; Engraved, #856, mockup `captureRing`): a line of the
   * new owner's colour on a dark casing, growing out from the ring of the city and fading; half as
   * strong for the opponent's capture. It runs on the flood's own clock, so it starts with the flood.
   */
  private captureRings(floods: readonly Flood[], scale: number): void {
    // Redrawn only while a ring leaves a city; an idle frame does not touch the Graphics.
    if (floods.length === 0 && !this.ringsDrawn) return;
    const g = this.rings.clear();
    this.ringsDrawn = false;
    for (const flood of floods) {
      if (flood.to === null) continue;
      const light = cityLight(flood.ms, flood.calm, flood.reduced);
      if (light === null) continue;
      const r = ringRadius(this.radiusOf(flood.node)) + light.ringRadius * scale;
      g.circle(flood.at.x, flood.at.y, r)
        .stroke({ width: CAPTURE.ring.casing * scale, color: CASING, alpha: light.ring })
        .stroke({
          width: CAPTURE.ring.line * scale,
          color: ownerColor(this.colours, flood.to),
          alpha: light.ring,
        });
      this.ringsDrawn = true;
    }
  }
}
