import { Container, type Text } from 'pixi.js';
import type { BakedSprite } from '@client/render/bake.ts';
import { helmetFit } from '@client/render/helmetFit.ts';
import { edgeRadius, figureWidth } from '@client/render/placeLayout.ts';
import { EDGE_GAP, FIGURE, HELMET_CLEAR, HELMET_ENGRAVED } from '@client/render/style.ts';
import { Token as Base, type EntityKit, type TokenSpec } from 'real:shapes';
import { HELMET_LEAST, LEAST, here, over } from '../now.ts';
import { numberSpec, plateSpec, sizeStep, tabSpec } from '../numbers.ts';

export * from 'real:shapes';

/** The parts of the client's token this one moves about. */
interface Parts {
  body: Container;
  question: Text;
  label: Container;
  shape: { middle: { x: number; y: number } } | null;
  extent: { top: number; bottom: number };
  baseScale: number;
  counted: boolean;
}

/**
 * The client's helmet with its number drawn another way. The number is measured on the screen: `fit`
 * runs once a frame, after the views, when the scale of everything above the helmet is known.
 */
export class Token extends Base {
  /** The number of this mockup, over the charge and the beads. */
  private readonly top: BakedSprite;
  private spec: TokenSpec | null = null;
  /** The range of an enemy on a road whose plate has no room, and how much of it shows here. */
  range: { readonly text: string; readonly share: number } | null = null;
  /** The helmet of a big group is drawn no smaller than that of a small one. */
  private grow = 1;
  /** The font of the number on the screen, css px, for the measurements. */
  px = 0;

  constructor(kit: EntityKit, resolution: number) {
    super(kit, resolution);
    const p = this.parts;
    const screen = here.screen ?? kit.sprites;
    this.top = screen.sprite();
    this.view.addChild(this.top);
    this.top.label = 'number';
    here.tokens.add(this);
  }

  private get parts(): Parts {
    return this as unknown as Parts;
  }

  override set(spec: TokenSpec): void {
    this.spec = spec;
    super.set(spec);
  }

  /** The client's own scale, times `grow`. */
  // @ts-expect-error private in the client
  private shownScale(): number {
    return (Base.prototype as unknown as { shownScale(): number }).shownScale.call(this) * this.grow;
  }

  fit(): void {
    if (this.view.destroyed) {
      here.tokens.delete(this);
      return;
    }
    const p = this.parts;
    const { look } = here;
    const spec = this.spec;
    p.label.renderable = look === 'now';
    this.top.visible = false;
    if (look === 'now' || spec === null || p.shape === null || !this.view.visible) {
      if (this.grow !== 1) this.regrow(1);
      if (look === 'now') p.question.scale.set(1);
      return;
    }
    let above = 1;
    for (let c: Container | null = this.view.parent; c !== null; c = c.parent) above *= Math.abs(c.scale.x);
    const inside = spec.inside === true;
    const facing = p.body.scale.x;
    let least: number = inside ? HELMET_LEAST.inside : HELMET_LEAST.road;
    if (look === 'E') {
      least *= HELMET_LEAST.big;
      // The larger place of a city is filled by its helmet too, up to a limit on the screen.
      if (spec.fit !== undefined) least = Math.max(least, helmetFit(facing > 0 ? 'own' : 'enemy', HELMET_LEAST.most, spec.fit * above));
    }
    this.regrow(Math.max(1, least / Math.max(1e-6, this.width * above * p.baseScale)));
    // Css px per unit of the helmet as it stands (a swell takes the number along).
    const s = above * p.baseScale * this.grow;
    const { middle } = p.shape;
    const mid = { x: middle.x * facing, y: middle.y };
    p.question.scale.set(over(HELMET_ENGRAVED.question * s, 17) / (HELMET_ENGRAVED.question * s));
    const moved = this.range;
    const opacity = moved?.share ?? (p.label.visible ? p.label.alpha : 0);
    if (opacity <= 0) return;
    const range = spec.counts === null ? (moved?.text ?? spec.range ?? null) : null;
    const label = spec.counts === null ? range : String(spec.counts.units);
    if (label === null) return;
    const put = (sprite: BakedSprite, x: number, y: number, k: number): void => {
      sprite.visible = true;
      sprite.alpha = opacity;
      sprite.position.set(x, y);
      sprite.scale.set(k);
    };
    const under = p.extent.bottom + 1 / s;
    if (look === 'D') {
      const dir = facing > 0 ? 1 : -1;
      const from = inside && spec.fit !== undefined ? edgeRadius(spec.fit + HELMET_CLEAR - EDGE_GAP, here.zoom) / s : (this.width / 2 + 1.5 / s);
      this.top.set(tabSpec(label, LEAST.D, dir));
      put(this.top, dir * from, 0, 1 / s);
      return;
    }
    if (look === 'C' || (range !== null && moved === null)) {
      this.top.set(plateSpec(label, FIGURE.size));
      put(this.top, 0, under + FIGURE.size / 2 / s, 1 / s);
      return;
    }
    const px = moved === null ? over(HELMET_ENGRAVED.font * s, LEAST[look]) : Math.min(over(HELMET_ENGRAVED.font * s * 0.8, LEAST.range), (LEAST.range * this.width * s * 1.1) / figureWidth(label, LEAST.range));
    this.px = px;
    const baked = sizeStep(px);
    const k = px / baked / s;
    if (look !== 'B') {
      this.top.set(numberSpec(label, baked, false, look === 'A' ? '700' : '600'));
      put(this.top, mid.x, mid.y, k);
      return;
    }
    // Two inks, never both in one number: a half and half digit reads as another one. Dark: all charged.
    const covered = spec.counts !== null && spec.counts.charged >= spec.counts.units;
    this.top.set(numberSpec(label, baked, covered, covered ? '800' : '700'));
    put(this.top, mid.x, mid.y, k);
  }

  private regrow(grow: number): void {
    this.grow = grow;
    this.view.scale.set(this.shownScale());
  }

  /** The number as drawn, for the measurements; `null`: none. */
  numberSprite(): Container | null {
    const p = this.parts;
    if (!this.view.visible) return null;
    if (here.look === 'now') return p.label.alpha > 0 && p.label.visible ? p.label : null;
    return this.top.visible ? this.top : null;
  }
}
