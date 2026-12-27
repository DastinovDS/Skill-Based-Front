import { Container, Graphics } from 'pixi.js';
import type { MapFile } from '@client/protocol.gen.ts';
import { NameView as Client } from 'real:nameView';
import type { MapLayers } from '@client/render/layers.ts';
import { ownerColor, sideColours } from '@client/render/style.ts';
import { look } from '../look.ts';
import { TITLE_ICON, titleIcon } from './titleIcon.ts';

const KINDS = ['barracks', 'factory'] as const;

/** The client's place names with the buildings of C Title (#1065) beside them. */
export class NameView extends Client {
  private readonly icons = new Map<string, Graphics>();
  private readonly places: MapFile;

  constructor(map: MapFile, layers: MapLayers, radiusOf: (n: number) => number, resolution: number) {
    super(map, layers, radiusOf, resolution);
    this.places = map;
  }

  override refresh(withBar?: ReadonlySet<number>): void {
    super.refresh(withBar);
    const colours = sideColours(0);
    const captions = (this as unknown as { captions: ({ box: Container } | null)[] }).captions;
    for (const node of this.places.nodes) {
      const box = captions[node.id]?.box;
      const seen = look.nodes[node.id];
      if (box === undefined || seen === undefined) continue;
      const size = this.sizeOf(node.id);
      for (const kind of KINDS) {
        const has = seen.owner !== null && (kind === 'barracks' ? seen.has_barracks === true : seen.factory === true);
        const key = `${String(node.id)}:${kind}`;
        let icon = this.icons.get(key);
        if (icon === undefined) {
          if (!has) continue;
          icon = box.addChild(new Graphics());
          icon.scale.set(TITLE_ICON.size / TITLE_ICON.box);
          this.icons.set(key, icon);
        }
        icon.visible = has;
        if (!has || size === null || seen.owner === null) continue;
        icon.context = titleIcon(kind, ownerColor(colours, seen.owner), seen.owner !== 0);
        // The outline of the caption (3 px) counts in its measured width.
        const reach = (size.width - 3) / 2 + TITLE_ICON.gap + TITLE_ICON.half * TITLE_ICON.size * 0.95;
        icon.position.set(kind === 'barracks' ? -reach : reach, 2 + 7.7 + TITLE_ICON.lift);
      }
    }
  }
}
