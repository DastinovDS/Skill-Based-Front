import { Container, GraphicsContext, Text, TextStyle } from 'pixi.js';
import type { BakedSprite, SpriteCache } from './bake.ts';
import { helmetBackSpec, helmetBeadsSpec, helmetLevelSpec } from './bakedShapes.ts';
import type { PlayerId } from '../protocol.gen.ts';
import type { Point } from './camera.ts';
import { reducedMotion } from './motion.ts';
import { EaseTween } from './tween.ts';
import { chargeLevel, countLabel, unitSide } from './layout.ts';
import { helmet, helmetExtent, type Helmet, type HelmetKind } from '../units/helmet.ts';
import { helmetFit, helmetWidth } from './helmetFit.ts';
import { figureWidth, plateWidth } from './placeLayout.ts';
import { figureColor, figureSpec } from './placeShapes.ts';
import { onPieceFont, pieceFamily, usePieceFont } from './pieceFont.ts';
import {
  bakedFont,
  countPx,
  helmetGrow,
  numberSpec,
  questionScale,
  rangePx,
  type NumberInk,
} from './unitNumber.ts';
import {
  CASING,
  COUNT_FONT_SIZE,
  CUT,
  FIGURE,
  HELMET_ENGRAVED,
  HELMET_LEAST,
  INK,
  GLYPH_COLOR,
  PACKET_ENGRAVED,
  PACKET_SIDE,
  UNIT_SIDES,
  ownerColor,
  sideColours,
  type PlayerColours,
} from './style.ts';

/**
 * Shapes shared by every token, packet and mark. Like `MapView`, identical shapes share one
 * GraphicsContext; `destroy()` releases them all (a Graphics destroyed on its own leaves the
 * context it was given alone).
 */
export class EntityKit {
  readonly contexts: GraphicsContext[] = [];
  /** The baked sprites of the tokens (`bakedShapes.ts`): helmets. */
  readonly sprites: SpriteCache;
  /** The baked numbers of the tokens (`unitNumber.ts`), in CSS px. */
  readonly numbers: SpriteCache;
  /** A packet of the automatic supply: an engraved square (#858), turned along its road by the view. */
  readonly packet: Readonly<Record<PlayerId, GraphicsContext>>;
  readonly textStyle: TextStyle;
  readonly questionStyle: TextStyle;
  /** The tokens whose charge fill is still easing (#508): `advance` steps them, once per frame. */
  private readonly easing = new Set<Token>();
  /** Goes up when the font of the numbers has loaded: they are baked anew. */
  fontAge = 0;
  /** Every token with a view: `fit` sets their numbers, once per frame. */
  private readonly tokens = new Set<Token>();

  constructor(
    readonly me: PlayerId,
    sprites: SpriteCache,
    numbers: SpriteCache,
    /** The colours of the players by id (DEC-49); today's look by default. */
    readonly colours: PlayerColours = sideColours(me),
  ) {
    this.sprites = sprites;
    this.numbers = numbers;
    const square = (g: GraphicsContext, side: number): GraphicsContext =>
      g.rect(-side / 2, -side / 2, side, side);
    const packet = (owner: PlayerId): GraphicsContext =>
      this.context((g) => {
        square(g, PACKET_ENGRAVED.casing).fill(CASING);
        square(g, PACKET_SIDE).fill(ownerColor(colours, owner));
        // The opponent's packet has a dark centre: the side is not told by the hue alone.
        if (owner !== me) square(g, PACKET_SIDE * 0.4).fill(CASING);
        return square(g, PACKET_ENGRAVED.outline).stroke({
          width: PACKET_ENGRAVED.ink,
          color: INK,
          join: 'miter',
        });
      });
    this.packet = { 0: packet(0), 1: packet(1) };
    this.textStyle = new TextStyle({
      fontFamily: 'system-ui, sans-serif',
      fontSize: COUNT_FONT_SIZE,
      fontWeight: '700',
      fill: GLYPH_COLOR,
    });
    // The "?" of the Engraved helmet (#847): EB Garamond, ink on a cut.
    this.questionStyle = new TextStyle({
      fontFamily: pieceFamily(),
      fontSize: HELMET_ENGRAVED.question,
      fontWeight: '600',
      fill: INK,
      stroke: { color: CUT, width: 3, join: 'round' },
    });
    usePieceFont([this.questionStyle]);
    onPieceFont(() => {
      this.fontAge++;
    });
  }

  /** Registers a token for `fit`. */
  add(token: Token): void {
    this.tokens.add(token);
  }

  /**
   * Sets the number of every token for the size it is drawn at: once per frame, after the views have
   * placed and scaled them all.
   */
  fit(): void {
    for (const token of this.tokens) {
      if (token.view.destroyed) this.tokens.delete(token);
      else token.fit();
    }
  }

  /** Registers a token whose fill started to ease. */
  startEasing(token: Token): void {
    this.easing.add(token);
  }

  /**
   * Advances every easing charge fill by `dtMs` of real time (once per frame, from the render
   * loop). A token whose view is gone (swept by its pool) is dropped.
   */
  advance(dtMs: number): void {
    for (const token of this.easing) {
      if (token.view.destroyed || !token.advance(dtMs)) this.easing.delete(token);
    }
  }

  context(draw: (g: GraphicsContext) => GraphicsContext): GraphicsContext {
    const context = draw(new GraphicsContext());
    this.contexts.push(context);
    return context;
  }

  destroy(): void {
    for (const context of this.contexts) context.destroy();
    this.textStyle.destroy();
    this.questionStyle.destroy();
  }
}

/**
 * What a token shows. `counts: null`: numbers are unknown (an enemy seen without numbers).
 * `ghost`: a memory of a hidden place, dashed like an unknown one. `inside`: the icon of the units
 * in a city (a little smaller, with a thicker casing).
 */
export interface TokenSpec {
  owner: PlayerId;
  counts: { units: number; charged: number } | null;
  /**
   * The range of the units where only that is known («3-5», DEC-21, item 4), already written out
   * (`rangeLabel`): shown on a plate under the helmet instead of the "?", no charges, `counts` is `null`.
   */
  range?: string | null;
  /** The range stands in the dome: on a road, where the plate of the figure has no room (#1156). */
  rangeInside?: boolean;
  ghost?: boolean;
  inside?: boolean;
  /**
   * How far the helmet of a unit icon in a city may reach from its middle, world units (#940): the
   * inner side of the edge of the place, which stays whole. `undefined`: no limit.
   */
  fit?: number;
}

/** Fade and swell of a token that comes or goes, ms, and the size it starts from (#508). */
const PRESENCE_MS = 220;
const ENTER_SCALE = 0.78;
/** The swell on a change of the number of units: size at the start, ms. */
const BUMP_SCALE = 1.14;
const BUMP_MS = 260;

function specKey(spec: TokenSpec): string {
  // The charged count is the fill of the helmet, so it belongs to the key, not to the text.
  const counts =
    spec.counts === null ? '-' : `${String(spec.counts.units)}/${String(spec.counts.charged)}`;
  return `${String(spec.owner)}|A|${counts}|${spec.ghost === true ? 'g' : ''}${spec.inside === true ? 'i' : ''}${spec.rangeInside === true ? 'd' : ''}${spec.fit === undefined ? '' : `f${String(spec.fit)}`}|${spec.range ?? ''}`;
}

/** The helmet a token of `owner` shows: the viewer's faces right, the opponent's left. */
function helmetKind(me: PlayerId, owner: PlayerId): HelmetKind {
  return owner === me ? 'own' : 'enemy';
}

/**
 * A unit helmet (9.5, #784, variant Full of #775): own Rim facing right, the opponent's Cut facing
 * left (the body is flipped), the strap everywhere, the charge as a level in the dome with a smooth
 * edge (no dividers), dashed with "?" without numbers and for a ghost, and one number (all the units) in the middle of the
 * dome: dark when every unit is charged, else light with a dark edge (#1156). The children are created
 * once; `set` only swaps sprites and visibility, and does nothing when the spec is unchanged. The number
 * is measured on the screen, so it is set by `fit`, once per frame.
 */
export class Token {
  readonly view = new Container();
  /** The shape sprites: flipped (`scale.x = -1`) for an opponent's helmet, which faces left. */
  private readonly body = new Container();
  /** The helmet drawn now; `null`: nothing drawn yet. */
  private shape: Helmet | null = null;
  /** How far the drawing reaches above and below the origin (unscaled world units). */
  private extent = { top: 0, bottom: 0 };
  private readonly back: BakedSprite;
  private readonly level: BakedSprite;
  /** The shown height share of the fill: eases toward the one the snapshot gives (#508). */
  private readonly fill = new EaseTween(0);
  private readonly beads: BakedSprite;
  private readonly question: Text;
  private readonly number = new Container({ label: 'number', visible: false });
  private readonly inks: Readonly<Record<NumberInk, BakedSprite>>;
  /** What stands in each of `inks` now: its text, its baked size (`null`: a plate) and the font. */
  private readonly put: Record<NumberInk, { text: string; size: number | null; font: number }> = {
    ink: { text: '', size: null, font: 0 },
    cut: { text: '', size: null, font: 0 },
  };
  /** The box of the number, in its own units. */
  private readonly box = { w: 0, h: 0 };
  /** 1: the number is cut dark into the charge, 0: light. It turns with the fill. */
  private readonly cut = new EaseTween(0);
  private key = '';
  /** The count or the range; `null`: nothing is known. */
  private text: string | null = null;
  /** Where the number stands: in the dome, or on a plate under the helmet (a range). */
  private seat: 'dome' | 'plate' = 'dome';
  private isRange = false;
  private inside = false;
  private middle: Point = { x: 0, y: 0 };
  private numberWanted = false;
  private numberShare = 1;
  /** A big group is drawn no narrower than a small one. */
  private grow = 1;
  private swell = 1;
  /** The least width of the helmet now, CSS px; `null`: by the place it stands in (`HELMET_LEAST`). */
  least: number | null = null;
  /** The size step of the token now (`unitSide`), world units. */
  side: number = UNIT_SIDES[1];
  /** The width of the helmet as drawn now, fitted into a ring or not (`helmetFit`), world units. */
  width: number = helmetWidth(UNIT_SIDES[1], false);
  /** 0 (not there) to 1: a token that comes or goes fades and swells in or out (#508). */
  private readonly presence = new EaseTween(1, PRESENCE_MS);
  /** A short swell when the number of units changes (a merge, a split, a loss). */
  private readonly bump = new EaseTween(1, BUMP_MS);
  private baseScale = 1;
  private units = -1;

  constructor(
    private readonly kit: EntityKit,
    resolution: number,
  ) {
    // The shapes are baked sprites (U1, #347): the back (casing, strap, the dome without a charge), the
    // charge fill (a crop of the full dome), the beads of a dome with unknown numbers.
    this.back = kit.sprites.sprite();
    this.level = kit.sprites.sprite();
    this.level.visible = false;
    this.beads = kit.sprites.sprite();
    this.beads.visible = false;
    this.question = new Text({
      text: '?',
      style: kit.questionStyle,
      anchor: 0.5,
      resolution,
      visible: false,
    });
    this.inks = { ink: kit.numbers.sprite(), cut: kit.numbers.sprite() };
    this.number.addChild(this.inks.ink, this.inks.cut);
    this.body.addChild(this.back, this.level, this.beads);
    this.view.addChild(this.body, this.question, this.number);
    kit.add(this);
  }

  /**
   * The box of the range on its plate under the helmet, or of the number in the dome, in the coordinates of
   * the token's parent (world units); `null`: none is shown. The tutorial lights it (review 4, P3).
   */
  countBox(): { x: number; y: number; w: number; h: number } | null {
    const { number, view } = this;
    if (!view.visible || !number.visible) return null;
    const k = number.scale.x * view.scale.x;
    const [w, h] = [this.box.w * k, this.box.h * k];
    const [x, y] = [view.x + number.x * view.scale.x, view.y + number.y * view.scale.x];
    return { x: x - w / 2, y: y - h / 2, w, h };
  }

  labels(): Text[] {
    return [this.question];
  }

  /** The top of the drawing above the origin (negative), unscaled world units: what hangs over it goes higher. */
  get top(): number {
    return this.extent.top;
  }

  /** The bottom of the drawing below the origin, unscaled world units: a plate under it goes lower. */
  get bottom(): number {
    return this.extent.bottom;
  }

  /** Scale of the whole token (the minimum size on screen, `symbolScale`). */
  setScale(scale: number): void {
    if (this.baseScale === scale && this.view.scale.x === this.shownScale()) return;
    this.baseScale = scale;
    this.view.scale.set(this.shownScale());
  }

  /** The scale to draw: the size on screen, the entry swell and the unit-count bump. */
  private shownScale(): number {
    return (
      this.baseScale *
      this.grow *
      this.swell *
      (ENTER_SCALE + (1 - ENTER_SCALE) * this.presence.value) *
      this.bump.value
    );
  }

  /** The width of the helmet with what it has grown (`HELMET_LEAST`), world units before its scale. */
  get drawnWidth(): number {
    return this.width * this.grow;
  }

  /** Draws the token, its number too, `swell` times as large for a moment (a hit, a merge). */
  setSwell(swell: number): void {
    if (swell === this.swell) return;
    this.swell = swell;
    this.view.scale.set(this.shownScale());
  }

  /** Puts the entry fade and the bump on the view. */
  private showMotion(): void {
    this.view.alpha = this.presence.value;
    this.view.scale.set(this.shownScale());
  }

  /** A token that has just come into being: fades and swells in (not for "less motion"). */
  enter(): void {
    if (reducedMotion()) return;
    this.presence.snap(0);
    this.presence.setTarget(1);
    this.showMotion();
    this.kit.startEasing(this);
  }

  /** Fades the token out; `gone` says when it has finished. */
  leave(): void {
    if (reducedMotion()) this.presence.snap(0);
    else this.presence.setTarget(0);
    this.showMotion();
    if (this.presence.active) this.kit.startEasing(this);
  }

  /** The token is wanted again (it was leaving): fades back in from where it is. */
  revive(): void {
    if (this.presence.target === 1) return;
    this.presence.setTarget(1);
    this.showMotion();
    this.kit.startEasing(this);
  }

  /** Faded out for good: its owner may destroy it. */
  get gone(): boolean {
    return this.presence.target === 0 && this.presence.value === 0;
  }

  /** The number of units shows only when asked to and the numbers are known. */
  setLabel(show: boolean): void {
    this.numberWanted = show;
  }

  /** How much of the number shows, 0 to 1: the figure of a place says it instead (ui-style 93). */
  setNumber(share: number): void {
    this.numberShare = share;
  }

  /**
   * Sets the number and the least width of the helmet for the size it is drawn at now (`EntityKit.fit`).
   * A swell takes the number along. A texture is made only for a new number or between two baked sizes.
   */
  fit(): void {
    const { view, number, text } = this;
    let above = 1;
    for (let c: Container | null = view; c !== null; c = c.parent) {
      if (!c.visible) return;
      if (c !== view) above *= Math.abs(c.scale.x);
    }
    const still = above * this.baseScale;
    const least = this.least ?? (this.inside ? HELMET_LEAST.inside : HELMET_LEAST.road);
    const grow = helmetGrow(this.width * still, least);
    if (grow !== this.grow) {
      this.grow = grow;
      view.scale.set(this.shownScale());
    }
    // CSS px of a unit of the helmet as it stands.
    const s = still * grow;
    if (s <= 0) return;
    if (this.question.visible) this.question.scale.set(questionScale(s));
    number.visible = text !== null && this.numberWanted && this.numberShare > 0;
    if (text === null || !number.visible) return;
    number.alpha = this.numberShare;
    const { ink, cut } = this.inks;
    if (this.seat === 'plate') {
      cut.visible = false;
      ink.visible = true;
      ink.alpha = 1;
      this.show('ink', text, null);
      this.box.w = plateWidth(text);
      this.box.h = FIGURE.size;
      number.scale.set(1 / s);
      number.position.set(0, this.extent.bottom + (1 + FIGURE.size / 2) / s);
      return;
    }
    const px = this.isRange ? rangePx(text, s, this.width * s) : countPx(s);
    const baked = bakedFont(px);
    const dark = this.cut.value;
    ink.visible = dark < 1;
    cut.visible = dark > 0;
    ink.alpha = 1 - dark;
    cut.alpha = dark;
    if (ink.visible) this.show('ink', text, baked);
    if (cut.visible) this.show('cut', text, baked);
    this.box.w = figureWidth(text, baked);
    this.box.h = baked;
    number.scale.set(px / baked / s);
    number.position.set(this.middle.x, this.middle.y);
  }

  /** Puts `text` on the sprite of `ink`, baked at `size`; `null`: on a plate. The same again does nothing. */
  private show(ink: NumberInk, text: string, size: number | null): void {
    const put = this.put[ink];
    const font = this.kit.fontAge;
    if (this.inks[ink].spec !== null && put.text === text && put.size === size && put.font === font)
      return;
    this.put[ink] = { text, size, font };
    this.inks[ink].set(
      size === null ? figureSpec(text, figureColor('enemy', false)) : numberSpec(text, size, ink),
    );
  }

  /**
   * Puts the shown fill height on the sprite, hidden when empty: the bottom of the baked dome up to
   * the level (a crop of its frame, #784).
   */
  private showFill(): void {
    const shown = this.fill.value;
    this.level.visible = shown > 0 && this.level.spec !== null;
    const h = this.shape;
    if (h === null) return;
    // The level box ends 1 unit under the dome: the crop counts from there.
    if (shown > 0) this.level.cropBottom(1 + shown * (h.domeBottom - h.domeTop));
  }

  /**
   * Steps the easing fill by `dtMs` (called by `EntityKit.advance`); `false` once it has settled.
   * Only the crop of the baked fill changes: no texture is made.
   */
  advance(dtMs: number): boolean {
    this.fill.step(dtMs);
    this.showFill();
    this.cut.step(dtMs);
    this.presence.step(dtMs);
    this.bump.step(dtMs);
    this.showMotion();
    return this.fill.active || this.cut.active || this.presence.active || this.bump.active;
  }

  set(spec: TokenSpec): void {
    const key = specKey(spec);
    if (key === this.key) return;
    const first = this.key === '';
    this.key = key;
    // A change of the number of units swells the token for a moment (not a new one, not "less motion").
    const units = spec.counts?.units ?? -1;
    if (!first && units !== this.units && units >= 0 && this.units >= 0 && !reducedMotion()) {
      this.bump.snap(BUMP_SCALE);
      this.bump.setTarget(1);
      this.showMotion();
      this.kit.startEasing(this);
    }
    this.units = units;
    const { counts, owner } = spec;
    const side = unitSide(counts === null ? null : counts.units);
    this.side = side;
    const range = spec.range ?? null;
    const color = ownerColor(this.kit.colours, owner);
    const inside = spec.inside === true;
    // A token with unknown numbers and a memory (ghost) are dashed.
    const dashed = counts === null || spec.ghost === true;

    // The fill eases to a new level (#508); a token that is new, unknown or a memory and "less
    // motion" show the level at once.
    const level = counts === null ? 0 : chargeLevel(counts.units, counts.charged);
    const snap = first || counts === null || spec.ghost === true || reducedMotion();

    this.drawHelmet(spec, side, color, inside, dashed);
    // The ink of the number turns with the fill: dark only when every unit is charged.
    const cut = counts !== null && counts.units > 0 && counts.charged >= counts.units ? 1 : 0;
    if (snap) {
      this.fill.snap(level);
      this.cut.snap(cut);
    } else {
      this.fill.setTarget(level);
      this.cut.setTarget(cut);
    }
    this.showFill();
    if (this.fill.active || this.cut.active) this.kit.startEasing(this);

    this.text = counts !== null ? countLabel(counts.units) : range;
    this.isRange = counts === null;
    this.inside = inside;
    // A range is wider than a number: it goes on a plate under the helmet, unless that has no room.
    this.seat = this.isRange && spec.rangeInside !== true ? 'plate' : 'dome';
  }

  /**
   * The helmet (#784, variant Full of #775): own Rim facing right, the opponent's Cut facing left
   * (the body is flipped), the strap everywhere, the charge as a level in the dome with a smooth
   * edge (no dividers), the number of units in the middle of the dome.
   */
  private drawHelmet(
    spec: TokenSpec,
    side: number,
    color: number,
    inside: boolean,
    dashed: boolean,
  ): void {
    const kind = helmetKind(this.kit.me, spec.owner);
    const full = helmetWidth(side, inside);
    const width = spec.fit === undefined ? full : helmetFit(kind, full, spec.fit);
    this.width = width;
    const h = helmet(kind, width);
    this.shape = h;
    const facing = kind === 'own' ? 1 : -1;
    this.body.scale.x = facing;
    const reach = helmetExtent(h);
    this.extent = { top: reach.top, bottom: reach.bottom };
    const { counts } = spec;
    const spent = counts !== null && counts.units > 0 && counts.charged === 0;
    const look = dashed ? 'dashed' : spent ? 'spent' : 'solid';
    this.back.set(helmetBackSpec(kind, width, color, look, inside));
    if (counts !== null) this.level.set(helmetLevelSpec(kind, width, color));
    this.level.position.set(0, 0);
    this.beads.visible = dashed;
    if (dashed) this.beads.set(helmetBeadsSpec(kind, width, color));
    this.middle = { x: h.middle.x * facing, y: h.middle.y };
    this.question.visible = counts === null && (spec.range ?? null) === null;
    this.question.position.set(this.middle.x, this.middle.y);
  }
}
