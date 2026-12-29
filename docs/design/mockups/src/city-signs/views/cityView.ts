import { Container, Graphics, Text } from 'pixi.js';
import type { MapFile, PlayerId } from '@client/protocol.gen.ts';
import { ringRadius, vpBadgeAt } from '@client/render/cityLayout.ts';
import { INK, VP_BADGE_LIFT } from '@client/render/style.ts';
import { CityView as Client } from 'real:cityView';
import { here } from '../now.ts';
import { drawPlace, drawWall, stepOut, type Place } from '../places.ts';
import { signs } from '../signs.ts';

export * from 'real:cityView';

interface State {
  readonly owner: PlayerId | null;
  readonly capacity: number | null;
  readonly garrison: number;
  readonly warehouse: number | null;
  readonly warehouseCap: number | null;
}

interface Inside {
  readonly map: MapFile;
  readonly me: PlayerId;
  readonly states: (State | null)[];
  readonly cities: Container[];
  readonly rings: Container[];
  readonly bars: Container[];
  readonly badges: (Container | null)[];
  colorOf(owner: PlayerId | null): number | undefined;
}
interface Hand {
  readonly root: Container;
  readonly wall: Graphics;
  readonly ring: Container;
  readonly store: Container;
  readonly pens: { readonly ring: Graphics; readonly store: Graphics };
  readonly words: Text[];
  key: string;
}

/** The cities of the client; their ring and their store in the look of the page, each sign as far as it is shown. */
export class CityView extends Client {
  private readonly hands = new Map<number, Hand>();
  private zoom = 1;
  private pixels = 1;
  private warned: ReadonlySet<number> = new Set();

  /** The cities with a warning ring round them. */
  override update(...args: Parameters<Client['update']>): void {
    super.update(...args);
    this.warned = new Set(args[0].view.nodes.filter((n) => n.attrition_in !== null || n.starve_in !== null).map((n) => n.id));
  }

  override setCameraScale(scale: number): void {
    super.setCameraScale(scale);
    this.zoom = scale;
  }

  override setLabelResolution(resolution: number): void {
    super.setLabelResolution(resolution);
    this.pixels = Math.max(2, window.devicePixelRatio);
  }

  override advance(ms: number): void {
    super.advance(ms);
    const self = this as unknown as Inside;
    here.drawn.clear();
    here.steps.clear();
    here.places.clear();
    for (const node of self.map.nodes) {
      const state = self.states[node.id];
      const [ring, bar, badge] = [self.rings[node.id], self.bars[node.id], self.badges[node.id]];
      if (state === null || state === undefined || state.capacity === null || ring === undefined || bar === undefined) continue;
      const [room, store] = [signs.show('room', node.id), signs.show('store', node.id)];
      const step = here.today ? 0 : stepOut(here.look, this.radiusOf(node.id), this.zoom);
      here.steps.set(node.id, step);
      if (badge !== null && badge !== undefined) {
        badge.alpha = signs.show('vp', node.id);
        const at = vpBadgeAt(this.radiusOf(node.id));
        const k = 1 + step / this.zoom / (ringRadius(this.radiusOf(node.id)) + VP_BADGE_LIFT);
        badge.position.set(at.x * k, at.y * k);
      }
      const own = state.owner === self.me;
      const place: Place = {
        radius: this.radiusOf(node.id),
        capacity: state.capacity,
        units: own ? (signs.fighting(node.id) ?? state.garrison) : 0,
        own,
        color: self.colorOf(state.owner) ?? INK,
        stock: state.warehouse,
        room: state.warehouseCap ?? state.warehouse ?? 0,
        warned: this.warned.has(node.id) && signs.show('alarms', node.id) > 0.5,
        zoom: this.zoom,
      };
      here.places.set(node.id, place);
      const client = here.today || here.look === 'now';
      ring.visible = bar.visible = client;
      ring.alpha = room;
      bar.alpha = store;
      if (state.warehouse === null) bar.visible = false;
      const hand = this.hand(self, node.id, bar);
      hand.root.scale.set(1 / this.zoom);
      hand.wall.alpha = here.today ? 0 : 1 - room;
      hand.ring.alpha = room;
      hand.store.alpha = store;
      hand.ring.visible = hand.store.visible = !client;
      const key = `${here.look}:${String(client)}:${JSON.stringify(place)}`;
      if (hand.key !== key) {
        hand.key = key;
        this.draw(hand, place, client);
      }
      if (!client) here.drawn.set(node.id, this.last.get(node.id) ?? { ring: [], store: [], words: [], bottom: 0 });
    }
  }

  private readonly last = new Map<number, NonNullable<ReturnType<typeof drawPlace>>>();

  private hand(self: Inside, id: number, bar: Container): Hand {
    const made = this.hands.get(id);
    if (made !== undefined) return made;
    const city = self.cities[id] as Container;
    const root = new Container({ label: `places-${String(id)}` });
    city.addChildAt(root, city.getChildIndex(bar) + 1);
    const wall = root.addChild(new Graphics());
    const ring = root.addChild(new Container());
    const store = root.addChild(new Container());
    const hand: Hand = { root, wall, ring, store, pens: { ring: ring.addChild(new Graphics()), store: store.addChild(new Graphics()) }, words: [], key: '' };
    this.hands.set(id, hand);
    return hand;
  }

  private draw(hand: Hand, place: Place, client: boolean): void {
    hand.pens.ring.clear();
    hand.pens.store.clear();
    hand.wall.clear();
    for (const w of hand.words.splice(0)) w.destroy();
    drawWall(hand.wall, place, here.look);
    if (client) return;
    const drawn = drawPlace(here.look, hand.pens, place);
    if (drawn === null) return;
    for (const [id, h] of this.hands) if (h === hand) this.last.set(id, drawn);
    for (const w of drawn.words) {
      const text = new Text({
        text: w.text,
        style: { fontFamily: "'EB Garamond', Georgia, serif", fontSize: 15, fontWeight: '700', fill: INK, fontVariant: 'normal' },
        anchor: { x: 0, y: 0.5 },
        resolution: this.pixels,
      });
      text.position.set(w.x, w.y);
      (w.on === 'ring' ? hand.ring : hand.store).addChild(text);
      hand.words.push(text);
    }
  }
}
