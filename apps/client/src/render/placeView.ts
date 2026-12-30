import { Container, Graphics, type RenderLayer } from 'pixi.js';
import type { BakedSprite, SpriteCache } from './bake.ts';
import type { Point } from './camera.ts';
import {
  edgeRadius,
  figureText,
  plateWidth,
  footOf,
  laurelAt,
  linkAt,
  shieldAt,
  starAt,
  storeRow,
  storeSize,
  type Foot,
  type PlaceLook,
} from './placeLayout.ts';
import {
  bakedSize,
  bakedZoom,
  drawHunger,
  drawLink,
  drawSurplus,
  edgeScale,
  edgeSpec,
  figureColor,
  figureSpec,
  laurelSpec,
  shieldSpec,
  starSpec,
  storeSpec,
} from './placeShapes.ts';

import { FIGURE } from './style.ts';

const NO_FOOT: Foot = { figure: 0, store: 0, bottom: 0 };

/** The room round a small sign that still counts as pointing at it, CSS px. */
const SIGN_SLACK = 3;

/**
 * What is drawn round one place (ui-style 93, G "Foot", #1107): the edge under the groups, and over
 * them the figure of its room, its store and the signs on the edge (`over`, drawn by the layer of the
 * badges so that a stroke of a selection never crosses them; a place in the fog stays under the veil).
 *
 * All of it is baked sprites in CSS px (`placeShapes.ts`), set again only when the snapshot, the zoom
 * or the share of the figure changes; `live` redraws the two clocks of an overfull or a hungry place
 * once a snapshot.
 */
export class PlaceView {
  private readonly root = new Container({ label: 'place' });
  private readonly edge: BakedSprite;
  private readonly over = new Container({ label: 'place-signs' });
  private readonly figure: BakedSprite;
  private readonly store: BakedSprite;
  private readonly points: BakedSprite;
  private readonly star: BakedSprite;
  private readonly shield: BakedSprite;
  /** The amber shapes that run as clocks; made for the first place that needs them. */
  private live: Graphics | null = null;
  private look: PlaceLook | null = null;
  private key = '';
  private zoom = 1;
  /** How much of the figure shows, 0 to 1 (`SignFade`). */
  private shown = 0;
  /** The figure says the room of the place, not a range alone (`roomDue`). */
  private room = true;
  /** What the figure said last: a figure that goes keeps it. */
  private said: string | null = null;
  private pointsOn = true;
  private lifted = false;
  private foot: Foot = NO_FOOT;

  constructor(
    city: Container,
    private readonly front: RenderLayer,
    sprites: SpriteCache,
  ) {
    this.edge = this.root.addChild(sprites.sprite());
    this.root.addChild(this.over);
    this.figure = this.over.addChild(sprites.sprite());
    this.store = this.over.addChild(sprites.sprite());
    this.points = this.over.addChild(sprites.sprite());
    this.star = this.over.addChild(sprites.sprite());
    this.shield = this.over.addChild(sprites.sprite());
    this.edge.label = 'edge';
    this.figure.label = 'figure';
    this.store.label = 'store';
    this.points.label = 'points';
    this.star.label = 'star';
    this.shield.label = 'shield';
    this.root.visible = false;
    city.addChild(this.root);
  }

  /** What the snapshot says of the place; `null`: nothing is known yet (a map without a snapshot). */
  set(look: PlaceLook | null): void {
    const key = look === null ? '' : JSON.stringify(look);
    if (key === this.key) return;
    this.key = key;
    this.look = look;
    this.draw();
  }

  /** The camera scale: the signs keep their own sizes on the screen. */
  setZoom(zoom: number): void {
    if (zoom === this.zoom || zoom <= 0) return;
    this.zoom = zoom;
    this.draw();
  }

  /** How much of the figure shows: it fades in place and the store makes room for it. */
  setShown(share: number): void {
    if (share === this.shown) return;
    this.shown = share;
    this.draw();
  }

  /** The figure says the room of the place too, or a range alone. */
  setRoom(on: boolean): void {
    if (on === this.room) return;
    this.room = on;
    if (this.shown > 0) this.draw();
  }

  /** The text of the figure now. One that fades out as its place loses its reason does not change. */
  private figureText(): string | null {
    const { look, room, said } = this;
    if (look === null || this.shown === 0) return null;
    const text = figureText(look, room);
    return !room && look.span === null && text !== null && said !== null ? said : text;
  }

  /** The victory points show (a tutorial chapter hides them until they are explained). */
  setPoints(on: boolean): void {
    this.pointsOn = on;
    this.points.visible = on && this.points.spec !== null;
  }

  /** The signs stand over the strokes and the groups, or, in the fog, under its veil. */
  setLift(lift: boolean): void {
    if (lift === this.lifted) return;
    this.lifted = lift;
    if (lift) this.front.attach(this.over);
    else this.front.detach(this.over);
  }

  /** The font of the figures came: they are baked anew. */
  refresh(): void {
    this.draw();
  }

  /** Where the name of the place begins, CSS px below its middle. */
  get bottom(): number {
    return this.foot.bottom;
  }

  /** How much of the figure shows, 0 to 1. */
  get figureShare(): number {
    return this.shown;
  }

  /** The plate of the figure, CSS px from the middle of the place; `null`: it does not show. */
  figureBox(): { x: number; y: number; w: number; h: number } | null {
    const text = this.figureText();
    if (text === null) return null;
    const w = plateWidth(text);
    return { x: -w / 2, y: this.foot.figure - FIGURE.size / 2, w, h: FIGURE.size };
  }

  /**
   * The boxes of the place and its signs, CSS px from its middle: the edge, the column under it
   * (figure and store, down to where the name begins) and the signs on the edge.
   */
  signBoxes(): { x0: number; y0: number; x1: number; y1: number }[] {
    const { look, zoom } = this;
    if (look === null || zoom <= 0) return [];
    const r = edgeRadius(look.radius, zoom);
    const square = (x: number, y: number, h: number) => ({
      x0: x - h,
      y0: y - h,
      x1: x + h,
      y1: y + h,
    });
    const out = [square(0, 0, r)];
    const charge = this.charge(0);
    const half = Math.max(
      (this.figureBox()?.w ?? 0) / 2,
      charge !== null && this.store.visible ? -charge.x + storeSize(zoom) : 0,
    );
    if (half > 0) out.push({ x0: -half, y0: r, x1: half, y1: this.foot.bottom });
    for (const [sprite, at] of [
      [this.star, starAt],
      [this.points, laurelAt],
      [this.shield, shieldAt],
    ] as const) {
      if (!sprite.visible) continue;
      const { x, y, size } = at(look.radius, zoom);
      out.push(square(x, y, size));
    }
    return out;
  }

  /**
   * The signs that say a line on hover (#1092), CSS px from the middle of the place: the warehouse
   * row while it shows, and the shield of the ground.
   */
  lineSigns(): {
    sign: 'warehouse' | 'groundUp' | 'groundDown';
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }[] {
    const { look, zoom } = this;
    if (look === null || zoom <= 0) return [];
    const out: ReturnType<PlaceView['lineSigns']> = [];
    const first = this.charge(0);
    const last = this.charge(look.room - 1);
    if (this.store.visible && first !== null && last !== null) {
      const h = storeSize(zoom) + SIGN_SLACK;
      out.push({
        sign: 'warehouse',
        x0: first.x - h,
        y0: first.y - h,
        x1: last.x + h,
        y1: first.y + h,
      });
    }
    if (this.shield.visible) {
      const { x, y, size } = shieldAt(look.radius, zoom);
      const h = size + SIGN_SLACK;
      out.push({
        sign: look.ground > 0 ? 'groundUp' : 'groundDown',
        x0: x - h,
        y0: y - h,
        x1: x + h,
        y1: y + h,
      });
    }
    return out;
  }

  /** The middle of the charge `index` of the store, CSS px from the middle of the place; `null`: no store. */
  charge(index: number): Point | null {
    const { look } = this;
    if (look === null || look.stock === null) return null;
    const xs = storeRow(look.room, storeSize(this.zoom));
    const x = xs[Math.min(xs.length - 1, Math.max(0, index))];
    return x === undefined ? null : { x, y: this.foot.store };
  }

  destroy(): void {
    this.setLift(false);
    this.root.destroy({ children: true });
  }

  private draw(): void {
    const { look, zoom } = this;
    this.root.visible = look !== null;
    if (look === null) {
      this.foot = NO_FOOT;
      return;
    }
    this.root.scale.set(1 / zoom);
    this.foot = footOf(look, zoom, this.shown);

    const at = bakedZoom(zoom);
    this.edge.set(edgeSpec(look, at));
    this.edge.scale.set(edgeScale(look.radius, zoom, at));

    const text = this.figureText();
    this.said = text;
    this.figure.visible = text !== null;
    if (text !== null) {
      this.figure.set(figureSpec(text, figureColor(look.side, look.over !== null)));
      this.figure.position.set(0, this.foot.figure);
      this.figure.alpha = this.shown;
    }

    this.drawStore(look);
    // An empty capital shows its star on the disc; the edge has it while a helmet covers that.
    const star = look.kind === 'capital' && look.helmet;
    sign(this.star, star ? starAt(look.radius, zoom) : null, (size) => starSpec(look.side, size));
    const points = look.kind === 'city' && look.vp > 0;
    sign(this.points, points ? laurelAt(look.radius, zoom) : null, (size) =>
      laurelSpec(look.vp, size),
    );
    if (points) this.points.visible = this.pointsOn;
    sign(this.shield, look.ground === 0 ? null : shieldAt(look.radius, zoom), (size) =>
      shieldSpec(look.ground, size),
    );
    this.drawLive(look);
  }

  private drawStore(look: PlaceLook): void {
    const { stock, room } = look;
    this.store.visible = stock !== null && room > 0 && !look.fighting;
    if (stock === null || room <= 0 || look.fighting) return;
    const h = storeSize(this.zoom);
    const size = bakedSize(h);
    // With an empty store the hunger takes the charges of the units: nothing melts here.
    const hungry = look.hunger !== null && stock > 0;
    this.store.set(storeSpec({ room, stock, color: look.color, short: look.short, hungry }, size));
    this.store.scale.set(h / size);
    this.store.position.set(0, this.foot.store);
  }

  /** The last unit too many and the next charge of a hungry place: clocks, set with each snapshot. */
  private drawLive(look: PlaceLook): void {
    const { over, hunger, stock } = look;
    this.live?.clear();
    if (over === null && hunger === null) return;
    this.live ??= this.over.addChild(new Graphics({ label: 'clocks' }));
    const { live, zoom } = this;
    if (over !== null) drawSurplus(live, look, over, zoom);
    if (hunger === null || stock === null) return;
    const next = stock > 0 ? this.charge(stock - 1) : null;
    if (next !== null) drawHunger(live, next.x, next.y, storeSize(zoom), hunger);
    drawLink(live, linkAt(look, zoom, this.shown));
  }
}

/** Puts a sign of the size `at.size` where it stands: the baked size next to it, scaled; `null`: none. */
function sign(
  sprite: BakedSprite,
  at: (Point & { readonly size: number }) | null,
  spec: (size: number) => Parameters<BakedSprite['set']>[0],
): void {
  sprite.visible = at !== null;
  if (at === null) {
    sprite.set(null);
    return;
  }
  const size = bakedSize(at.size);
  sprite.set(spec(size));
  sprite.scale.set(at.size / size);
  sprite.position.set(at.x, at.y);
}
