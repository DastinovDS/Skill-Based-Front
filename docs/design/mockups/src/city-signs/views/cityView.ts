import { Container, Graphics, Text } from 'pixi.js';
import type { RenderLayer } from 'pixi.js';
import type { MapFile, NodeView, PlayerId } from '@client/protocol.gen.ts';
import { starvingNodes } from '@client/render/flowLayout.ts';
import { knownOfSeen } from '@client/render/rangeLabel.ts';
import { INK } from '@client/render/style.ts';
import { CityView as Client } from 'real:cityView';
import { here } from '../now.ts';
import { drawPlace, stepOut, type Drawn, type Pens, type Place } from '../places.ts';
import { signs } from '../signs.ts';

export * from 'real:cityView';

interface State {
  readonly owner: PlayerId | null;
  readonly capacity: number | null;
  readonly garrison: number;
  readonly occupied: boolean;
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
  readonly room: Container;
  readonly over: Container;
  readonly pens: Pens;
  readonly words: Text[];
  drawn: Drawn | null;
  key: string;
}

/** The ticks between two losses under `mvp-7`: a unit of a crowded city, a charge of a hungry one. */
const EVERY = { unit: 30, charge: 100 } as const;

/** The cities of the client; what stands round them in the look of the page. */
export class CityView extends Client {
  private readonly hands = new Map<number, Hand>();
  private readonly front: RenderLayer;
  private zoom = 1;
  private pixels = 1;
  private nodes: readonly NodeView[] = [];
  private short: ReadonlySet<number> = new Set();

  constructor(...args: ConstructorParameters<typeof Client>) {
    super(...args);
    this.front = args[1].badges;
  }

  override update(...args: Parameters<Client['update']>): void {
    super.update(...args);
    const { view } = args[0];
    this.nodes = view.nodes;
    this.short = new Set(starvingNodes(view, (this as unknown as Inside).me));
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
      const seen = this.nodes[node.id];
      const [ring, bar, badge] = [self.rings[node.id], self.bars[node.id], self.badges[node.id]];
      if (state === null || state === undefined || state.capacity === null || seen === undefined || ring === undefined || bar === undefined) continue;
      const room = signs.show('room', node.id);
      here.steps.set(node.id, here.today ? 0 : stepOut(here.look, this.radiusOf(node.id), this.zoom));
      const own = state.owner === self.me;
      const known = seen.seen !== null && seen.detail !== 'fog' && seen.seen.level === 'exact' ? seen.seen.enemy_units : null;
      const fighting = signs.fighting(node.id);
      const units = own ? (fighting ?? state.garrison) : state.occupied ? known : null;
      const extra = own ? (units ?? 0) - state.capacity : 0;
      const place: Place = {
        kind: node.capital_of !== null ? 'capital' : node.kind === 'province' ? 'province' : 'city',
        whose: own ? 'own' : state.owner === null ? 'nobody' : 'enemy',
        radius: this.radiusOf(node.id),
        capacity: state.capacity,
        units,
        span: !own && units === null && seen.detail !== 'fog' && seen.seen !== null ? knownOfSeen(seen.seen).range : null,
        helmet: state.occupied,
        color: self.colorOf(state.owner) ?? INK,
        stock: state.warehouse,
        room: state.warehouseCap ?? state.warehouse ?? 0,
        short: this.short.has(node.id),
        vp: node.vp,
        ground: state.occupied ? (seen.terrain_mark ?? 0) : 0,
        over: extra > 0 && (seen.attrition_in !== null || seen.grace_left !== null) ? { n: extra, left: seen.attrition_in === null ? null : Math.min(1, seen.attrition_in / EVERY.unit) } : null,
        hunger: seen.starve_in === null ? null : Math.min(1, seen.starve_in / EVERY.charge),
        written: room,
        zoom: this.zoom,
      };
      here.places.set(node.id, place);
      const client = here.today || here.look === 'now';
      ring.renderable = bar.renderable = client;
      if (badge !== null && badge !== undefined) badge.renderable = client;
      const hand = this.hand(self, node.id, bar);
      hand.root.visible = !client;
      if (client) continue;
      hand.root.scale.set(1 / this.zoom);
      hand.room.alpha = room;
      // The stroke of a selection and a packet that leaves lie over the cities; the signs on the edge stay
      // whole over both. In the fog they stay under its veil.
      const lift = here.marked.has(node.id) || seen.detail !== 'fog';
      if (lift !== (hand.over.parentRenderLayer !== null)) {
        if (lift) this.front.attach(hand.over);
        else this.front.detach(hand.over);
      }
      const key = `${here.look}:${JSON.stringify(place)}`;
      if (hand.key !== key) {
        hand.key = key;
        this.draw(hand, place);
      }
      if (hand.drawn !== null) here.drawn.set(node.id, hand.drawn);
    }
  }

  private hand(self: Inside, id: number, bar: Container): Hand {
    const made = this.hands.get(id);
    if (made !== undefined) return made;
    const city = self.cities[id] as Container;
    const root = new Container({ label: `places-${String(id)}` });
    city.addChildAt(root, city.getChildIndex(bar) + 1);
    const on = root.addChild(new Graphics());
    const over = root.addChild(new Container());
    const room = over.addChild(new Container());
    const store = over.addChild(new Graphics());
    const top = over.addChild(new Graphics());
    const hand: Hand = { root, room, over, pens: { on, room: room.addChild(new Graphics()), store, top }, words: [], drawn: null, key: '' };
    this.hands.set(id, hand);
    return hand;
  }

  private draw(hand: Hand, place: Place): void {
    for (const pen of Object.values(hand.pens) as Graphics[]) pen.clear();
    for (const w of hand.words.splice(0)) w.destroy();
    hand.drawn = drawPlace(here.look, hand.pens, place);
    for (const w of hand.drawn?.words ?? []) {
      const text = new Text({
        text: w.text,
        style: { fontFamily: "'EB Garamond', Georgia, serif", fontSize: w.size, fontWeight: '700', fill: w.color },
        anchor: { x: 0, y: 0.5 },
        resolution: this.pixels,
      });
      text.position.set(w.x, w.y);
      (w.layer === 'room' ? hand.room : hand.over).addChild(text);
      hand.words.push(text);
    }
  }
}
