import { Graphics } from 'pixi.js';
import type { MapFile } from '../protocol.gen.ts';
import type { Point } from './camera.ts';
import { ringRadius } from './cityLayout.ts';
import { barbHead } from './casedArrow.ts';
import { hairFloor } from './engraving.ts';
import type { UndoMark } from './interaction.ts';
import type { MapLayers } from './layers.ts';
import { nodePoint, type TokenSpot } from './layout.ts';
import { reducedMotion } from './motion.ts';
import { CASING, FINE_RING, INK, REWIND } from './style.ts';
import { rewindLook, rewindRing } from './undoLayout.ts';

/**
 * The cue of `X` on the map (#764) in the Engraved style, Rewind (#851, ui-style 54b): the player
 * sees which action was undone, because a group turned back that fails to retake its node dies
 * (DEC-24, item G3). A three-quarter ring winds round the group (or round the city that lost its
 * recruit), its head leading the turn. The arrow winding back and the "nothing to undo" sign were
 * removed (#1100). Ink on a dark casing: the shape tells it, not a colour.
 *
 * `update` runs every frame; a cue lives on the clock, a few shapes for about a second.
 */
export class UndoView {
  private readonly g = new Graphics();
  private zoom = 1;
  private resolution = 1;

  constructor(
    private readonly map: MapFile,
    layers: MapLayers,
    private readonly radiusOf: (node: number) => number,
  ) {
    this.g.label = 'undo-cue';
    layers.layer.effects.addChild(this.g);
  }

  /** The camera (css px per world unit) and the device pixel ratio: hairlines keep one device pixel. */
  setCamera(zoom: number, resolution: number): void {
    this.zoom = zoom;
    this.resolution = resolution;
  }

  update(
    marks: readonly UndoMark[],
    spotOf: (group: string) => TokenSpot | undefined,
    now: number = performance.now(),
  ): void {
    const g = this.g;
    g.clear();
    const reduced = reducedMotion();
    const hair = hairFloor(this.zoom, this.resolution);
    for (const mark of marks) {
      const look = rewindLook(now - mark.at, reduced);
      if (look === null) continue;
      const spot = mark.group === null ? undefined : spotOf(mark.group);
      const at = spot ?? (mark.node === null ? undefined : nodePoint(this.map, mark.node));
      if (at === undefined) continue;
      // The ring hugs the helmet of a group (the mockup's `w * 0.62 + 5`), or the Fine ring of a city.
      const radius =
        spot !== undefined
          ? spot.width * spot.scale * 0.62 + REWIND.ring.gap
          : ringRadius(this.radiusOf(mark.node ?? 0)) + FINE_RING.r1;
      if (look.ringAlpha > 0) this.drawRing(at, radius, look.ring, look.ringAlpha, hair);
    }
  }

  destroy(): void {
    this.g.destroy();
  }

  /** The three-quarter ring winding round the group, its head leading the turn. */
  private drawRing(at: Point, radius: number, share: number, alpha: number, hair: number): void {
    const ring = rewindRing(at, radius, share);
    if (ring === null) return;
    const g = this.g;
    const R = REWIND.ring;
    const trace = (): void => {
      const [first, ...rest] = ring.arc;
      if (first === undefined) return;
      g.moveTo(first.x, first.y);
      for (const p of rest) g.lineTo(p.x, p.y);
    };
    trace();
    g.stroke({ width: R.casing, color: CASING, alpha, cap: 'round' });
    trace();
    g.stroke({ width: Math.max(R.ink, hair), color: INK, alpha, cap: 'round' });
    const H = REWIND.ringHead;
    const head = barbHead(ring.tip, ring.dir, H.length, H.width).flatMap((p) => [p.x, p.y]);
    g.poly(head).stroke({ width: H.casing, color: CASING, alpha, join: 'round' });
    g.poly(head).fill({ color: INK, alpha });
  }
}
