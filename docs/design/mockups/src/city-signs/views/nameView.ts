import type { Container, Graphics } from 'pixi.js';
import type { MapFile } from '@client/protocol.gen.ts';
import { CAPTION } from '@client/render/nameLayout.ts';
import { NameView as Base } from '../../recruit-at-city/views/nameView.ts';
import { TITLE_ICON } from '../../fight-line-up/views/titleIcon.ts';
import { here } from '../now.ts';
import { signs } from '../signs.ts';

export * from '../../recruit-at-city/views/nameView.ts';

type Kind = 'barracks' | 'factory';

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
      // A hammer strikes above its building: without the name beside it the store is right over it.
      const hammer = (['barracks', 'factory'] as const).some((kind) => self.works.get(`${String(n.id)}:${kind}`)?.visible === true);
      box.y = n.y + (drawn.bottom - 1 + (hammer ? 6 * (1 - signs.show('names', n.id)) : 0)) * box.scale.y;
    }
  }

  override animate(): void {
    super.animate();
    const self = this as unknown as Inside;
    self.place();
    for (const n of self.map.nodes) {
      const c = self.captions[n.id];
      if (c === undefined || c === null) continue;
      const name = signs.show('names', n.id);
      c.text.alpha = CAPTION[c.kind].alpha * name;
      const icon = (kind: Kind): Graphics | undefined => self.icons.get(`${String(n.id)}:${kind}`);
      const works = (kind: Kind): Graphics | undefined => self.works.get(`${String(n.id)}:${kind}`);
      const there = (kind: Kind): boolean => icon(kind)?.visible === true || works(kind)?.visible === true;
      // Without the name its buildings close up; one alone stands in the middle.
      const half = TITLE_ICON.half * TITLE_ICON.size;
      const shut = there('barracks') && there('factory') ? half + 3 : 0;
      const open = ((this.sizeOf(n.id)?.width ?? 0) - 3) / 2 + TITLE_ICON.gap + half * 0.95;
      for (const kind of ['barracks', 'factory'] as const) {
        const side = kind === 'barracks' ? -1 : 1;
        const [built, work] = [icon(kind), works(kind)];
        if (built !== undefined) built.x = side * (shut + (open - shut) * name);
        // A build is drawn where its building will stand, for a name in full; the container moves.
        if (work !== undefined) work.x = side * (shut + 2 - open) * (1 - name);
      }
      const door = self.work.get(n.id);
      const barracks = icon('barracks');
      if (door !== undefined && barracks !== undefined) door.x = barracks.x;
    }
  }
}
