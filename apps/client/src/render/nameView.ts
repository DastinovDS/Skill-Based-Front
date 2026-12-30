import { Container, Text, TextStyle } from 'pixi.js';
import type { MapFile } from '../protocol.gen.ts';
import type { MapLayers } from './layers.ts';
import {
  CAPTION,
  captionKind,
  captionScale,
  captionVisible,
  type CaptionKind,
} from './nameLayout.ts';
import type { SignFade } from './mapSigns.ts';
import { haloText, usePieceFont } from './pieceFont.ts';

interface Caption {
  readonly kind: CaptionKind;
  /** At the place, scaled to keep the size on screen. */
  readonly box: Container;
  readonly text: Text;
}

/**
 * The place names (#449): one pooled `Text` per node of the map, under the signs of the place, at a
 * constant size on screen (`nameLayout.ts`), hidden below the zoom threshold of its kind. The
 * names come from the map file only. The text is in screen px (the container is scaled by the
 * inverse of the camera), so it needs the device pixel ratio as its resolution, not the label
 * resolution of the world text. They live at the bottom of the `groups` layer: above the cities and
 * above the haze (a name in the fog keeps 4.5:1 against what is under it, ui-style 14.2, #1069), and
 * under the groups. `destroy()` releases every object.
 */
export class NameView {
  private readonly holder: Container;
  private readonly captions: (Caption | null)[];
  private readonly styles: Record<CaptionKind, TextStyle>;
  private cameraScale = 1;

  constructor(
    private readonly map: MapFile,
    layers: MapLayers,
    /** Where the caption of a place begins, world units below its middle (`CityView.captionTop`). */
    private readonly topOf: (node: number) => number,
    resolution: number,
  ) {
    const style = (kind: CaptionKind): TextStyle => {
      const { fontSize, halo, weight } = CAPTION[kind];
      return new TextStyle(haloText(fontSize, halo, weight));
    };
    this.styles = { city: style('city'), province: style('province') };
    usePieceFont([this.styles.city, this.styles.province]);
    this.holder = new Container({ label: 'node-names' });
    layers.layer.groups.addChildAt(this.holder, 0);
    this.captions = map.nodes.map((node) => {
      if (node.name === '') return null;
      const kind = captionKind(node.kind);
      const box = this.holder.addChild(new Container({ label: `name-${String(node.id)}` }));
      const text = box.addChild(
        new Text({
          text: node.name,
          style: this.styles[kind],
          anchor: { x: 0.5, y: 0 },
          alpha: CAPTION[kind].alpha,
          resolution,
          y: CAPTION.gapPx - CAPTION[kind].lift,
        }),
      );
      box.visible = false;
      return { kind, box, text };
    });
    this.place();
  }

  /** The camera moved: the size on screen, and which captions show. */
  setCameraScale(scale: number): void {
    if (scale === this.cameraScale) return;
    this.cameraScale = scale;
    this.place();
  }

  /**
   * The width on screen (CSS px) of the name of node `id`, its outline not counted (0: it has none):
   * the buildings of the city stand at its two ends (#1065).
   */
  widthOf(id: number): number {
    const caption = this.captions[id];
    if (caption === undefined || caption === null) return 0;
    return Math.max(0, caption.text.getLocalBounds().width - CAPTION[caption.kind].halo);
  }

  /** The text resolution: the device pixel ratio. */
  setLabelResolution(resolution: number): void {
    for (const caption of this.captions) {
      if (caption !== null && caption.text.resolution !== resolution) {
        caption.text.resolution = resolution;
      }
    }
  }

  /** The signs of the places changed with a snapshot: the captions stand under them. */
  refresh(): void {
    this.place();
  }

  /** The names of `moved` came or went a step (`City names`), and the captions of `pushed` moved. */
  show(names: SignFade, moved: readonly number[], pushed: readonly number[]): void {
    for (const id of moved) {
      const caption = this.captions[id];
      if (caption !== undefined && caption !== null)
        caption.text.alpha = CAPTION[caption.kind].alpha * names.of(id);
    }
    for (const id of moved) this.placeOne(id);
    for (const id of pushed) this.placeOne(id);
  }

  destroy(): void {
    this.holder.destroy({ children: true });
    this.styles.city.destroy();
    this.styles.province.destroy();
  }

  private place(): void {
    this.captions.forEach((_, id) => {
      this.placeOne(id);
    });
  }

  private placeOne(id: number): void {
    const caption = this.captions[id];
    const node = this.map.nodes[id];
    if (caption === undefined || caption === null || node === undefined) return;
    const visible = captionVisible(caption.kind, this.cameraScale);
    caption.box.visible = visible;
    if (!visible) return;
    caption.box.scale.set(captionScale(this.cameraScale));
    caption.box.position.set(node.x, node.y + this.topOf(id));
  }
}
