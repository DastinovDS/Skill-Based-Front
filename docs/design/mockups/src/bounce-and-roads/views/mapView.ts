/** The client's map with the own roads of `../roads.ts`; everything else is the client's. */
import { Graphics, GraphicsContext } from 'pixi.js';
import { MapView as Real } from 'real:mapView';
import { ownerColor } from '@client/render/style.ts';
import { LOOKS, road, type RoadId } from '../roads.ts';

export * from 'real:mapView';

/** The members of the client's view this one reads (private there). */
interface Inside {
  roads: { a: { x: number; y: number }; angle: number; length: number; key: string }[];
  colours: readonly [number, number];
  me: 0 | 1;
  shared: GraphicsContext[];
  dashesDirty: boolean;
  drawRoad(i: number): void;
  flushDashes(): void;
}
type Segment = { readonly from: number; readonly to: number; readonly style: string };

const place = (Real.prototype as unknown as { placeSegment(...a: unknown[]): void }).placeSegment;

export class MapView extends Real {
  /** Made on first use: the client's constructor draws the roads before the fields of this class are set. */
  declare private made: Map<string, GraphicsContext> | undefined;
  declare private drawn: RoadId | undefined;

  placeSegment(r: Inside['roads'][number], s: Segment, casing: Graphics, lanes: Graphics): void {
    place.call(this, r, s, casing, lanes);
    if (s.style !== 'own0' && s.style !== 'own1') return;
    const { me, colours } = this as unknown as Inside;
    const owner = s.style === 'own0' ? 0 : 1;
    const length = (s.to - s.from) * r.length;
    const look = LOOKS[road.v];
    const color = ownerColor(colours, owner);
    casing.context = this.context_('u', length, owner, (g) => {
      look.under(g, length, color, owner !== me);
    });
    lanes.context = this.context_('o', length, owner, (g) => look.over?.(g, length, color, owner !== me));
    casing.scale.set(1);
    lanes.scale.set(1);
  }

  private context_(part: string, length: number, owner: number, draw: (g: GraphicsContext) => void): GraphicsContext {
    const key = `${road.v}${part}${String(owner)}:${length.toFixed(2)}`;
    this.made ??= new Map();
    let c = this.made.get(key);
    if (c === undefined) {
      c = new GraphicsContext();
      draw(c);
      this.made.set(key, c);
      (this as unknown as Inside).shared.push(c);
    }
    return c;
  }

  /** Every frame: another look was picked. */
  override advance(ms: number): void {
    this.drawn ??= road.v;
    if (this.drawn !== road.v) {
      this.drawn = road.v;
      const inside = this as unknown as Inside;
      inside.roads.forEach((r, i) => {
        r.key = '';
        inside.drawRoad(i);
      });
      inside.dashesDirty = true;
      inside.flushDashes();
    }
    super.advance(ms);
  }
}
