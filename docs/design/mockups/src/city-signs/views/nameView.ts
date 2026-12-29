import type { Container, Graphics } from 'pixi.js';
import type { MapFile } from '@client/protocol.gen.ts';
import { CAPTION } from '@client/render/nameLayout.ts';
import { NameView as Base } from '../../recruit-at-city/views/nameView.ts';
import { TITLE_ICON } from '../../fight-line-up/views/titleIcon.ts';
import { here } from '../now.ts';
import { signs } from '../signs.ts';

export * from '../../recruit-at-city/views/nameView.ts';

interface Inside {
  readonly map: MapFile;
  readonly captions: ({ kind: 'city' | 'province'; box: Container; text: Container } | null)[];
  readonly icons: Map<string, Graphics>;
  readonly works: Map<string, Graphics>;
  readonly work: Map<number, Graphics>;
  readonly zoom: number;
  place(): void;
}

/** The names with their buildings: under the store as it is drawn now, each sign as far as it is shown. */
export class NameView extends Base {
  constructor(...args: ConstructorParameters<typeof Base>) {
    super(...args);
    const self = this as unknown as Inside;
    const base = self.place.bind(this);
    self.place = () => {
      base();
      this.settle();
    };
  }

  /** The name keeps clear of what stands under the city. */
  private settle(): void {
    const self = this as unknown as Inside;
    for (const n of self.map.nodes) {
      const [box, drawn] = [self.captions[n.id]?.box, here.drawn.get(n.id)];
      if (box === undefined || drawn === undefined) continue;
      box.y = Math.max(box.y, n.y + (drawn.bottom - 1) * box.scale.y);
    }
  }

  override animate(): void {
    super.animate();
    const self = this as unknown as Inside;
    self.place();
    for (const n of self.map.nodes) {
      const c = self.captions[n.id];
      if (c === undefined || c === null) continue;
      const name = signs.show(c.kind === 'city' ? 'names' : 'provinces', n.id);
      c.text.alpha = CAPTION[c.kind].alpha * name;
      const size = this.sizeOf(n.id);
      for (const kind of ['barracks', 'factory'] as const) {
        const key = `${String(n.id)}:${kind}`;
        const side = kind === 'barracks' ? -1 : 1;
        const icon = self.icons.get(key);
        // Without the name its buildings close up.
        const both = self.icons.get(`${String(n.id)}:barracks`)?.visible === true && self.icons.get(`${String(n.id)}:factory`)?.visible === true;
        const shut = both ? TITLE_ICON.half * TITLE_ICON.size + 2 : 0;
        const open = ((size?.width ?? 0) - 3) / 2 + TITLE_ICON.gap + TITLE_ICON.half * TITLE_ICON.size * 0.95;
        if (icon !== undefined) {
          icon.alpha = signs.show('buildings', n.id);
          icon.x = side * (shut + (open - shut) * name);
        }
        const works = self.works.get(key);
        if (works !== undefined) works.alpha *= signs.show('builds', n.id);
      }
      const door = self.work.get(n.id);
      const barracks = self.icons.get(`${String(n.id)}:barracks`);
      if (door !== undefined && barracks !== undefined) {
        door.x = barracks.x;
        door.alpha = barracks.alpha;
      }
    }
  }
}
