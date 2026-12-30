/**
 * One helmet of the recruit stack (#1084, ui-style 87) from baked sprites (`recruitShapes.ts`): not begun, with
 * its parts as far as they have come, or whole. Its lines are tinted and moved, nothing is drawn anew.
 */
import { Container } from 'pixi.js';
import type { BakedSprite, SpriteCache } from './bake.ts';
import { shade } from './bakedShapes.ts';
import { mixColor, type Parts } from './recruitLayout.ts';
import {
  bakedSize,
  dotsSpec,
  footOf,
  groundSpec,
  hingeOf,
  insideSpec,
  lineSpec,
} from './recruitShapes.ts';
import { HELMET_ENGRAVED, RECRUIT } from './style.ts';

/** From the ground up. The casings of the brim and the strap lie under the shell, their ink over it. */
const PARTS = [
  'ground',
  'dots',
  'liningGround',
  'liningRules',
  'liningRim',
  'insideGround',
  'insideRules',
  'bandCasing',
  'strapCasing',
  'rimCasing',
  'rim',
  'band',
  'strap',
] as const;
type PartName = (typeof PARTS)[number];

export class RecruitHelmet {
  readonly root = new Container({ visible: false });
  private readonly parts: Record<PartName, BakedSprite>;

  constructor(cache: SpriteCache) {
    const parts = {} as Record<PartName, BakedSprite>;
    for (const name of PARTS) parts[name] = this.root.addChild(cache.sprite());
    this.parts = parts;
  }

  hide(): void {
    this.root.visible = false;
  }

  /** Puts its middle at (`x`, `y`), `w` wide, and hides every part. */
  private start(x: number, y: number, w: number, alpha: number): number {
    const size = bakedSize(w);
    this.root.visible = alpha > 0.01;
    this.root.position.set(x, y);
    this.root.scale.set(w / size);
    this.root.alpha = alpha;
    for (const name of PARTS) this.parts[name].visible = false;
    return size;
  }

  private put(
    name: PartName,
    spec: Parameters<BakedSprite['set']>[0],
    tint: number,
    alpha: number,
    x = 0,
    y = 0,
  ): void {
    const sprite = this.parts[name];
    if (alpha <= 0) return;
    sprite.visible = true;
    sprite.set(spec);
    sprite.tint = tint;
    sprite.alpha = alpha;
    sprite.position.set(x, y);
  }

  /** A helmet that is not begun: a dark inside, a dotted outline (`dots`: how strong). */
  blank(x: number, y: number, w: number, tone: number, alpha: number, dots: number): void {
    const size = this.start(x, y, w, alpha);
    this.put('ground', groundSpec(size, true), 0xffffff, 1);
    this.put('dots', dotsSpec(size), tone, dots);
  }

  /** The parts of the unit under way on the helmet that is not begun. */
  making(
    x: number,
    y: number,
    w: number,
    tone: number,
    alpha: number,
    dots: number,
    parts: Parts,
    halt: number,
  ): void {
    this.blank(x, y, w, tone, alpha, dots);
    const size = bakedSize(w);
    // The ways are for a helmet at the normal zoom; the container scales by the rest.
    const k = size / RECRUIT.size;
    const ink = (light: number): number => mixColor(tone, RECRUIT.light, light);
    const { brim, strap, lining, shell } = parts;
    const small = size * RECRUIT.lining;
    const foot = footOf(size);
    const [lx, ly] = [foot.x * (1 - RECRUIT.lining), foot.y * (1 - RECRUIT.lining) + lining.y * k];
    this.spent('lining', small, tone, lining.alpha, RECRUIT.fight.stone.lift * halt, lx, ly);
    this.put('liningRim', lineSpec('rim', small, 'ink'), ink(lining.light), lining.alpha, lx, ly);
    this.spent('inside', size, tone, parts.inside, 0);
    const [bx, by] = [brim.x * k, brim.y * k];
    this.put('bandCasing', lineSpec('band', size, 'casing'), 0xffffff, brim.alpha, bx, by);
    this.put('band', lineSpec('band', size, 'ink'), ink(brim.light), brim.alpha, bx, by);
    // About its upper end.
    const hinge = hingeOf(size);
    const [c, s] = [Math.cos(strap.turn), Math.sin(strap.turn)];
    const [sx, sy] = [hinge.x - hinge.x * c + hinge.y * s, hinge.y - hinge.x * s - hinge.y * c];
    this.put('strapCasing', lineSpec('strap', size, 'casing'), 0xffffff, strap.alpha, sx, sy);
    this.put('strap', lineSpec('strap', size, 'ink'), ink(strap.light), strap.alpha, sx, sy);
    this.parts.strapCasing.rotation = strap.turn;
    this.parts.strap.rotation = strap.turn;
    const down = shell.y * k;
    this.put('rimCasing', lineSpec('rim', size, 'casing'), 0xffffff, shell.alpha, 0, down);
    this.put('rim', lineSpec('rim', size, 'ink'), ink(shell.light), shell.alpha, 0, down);
  }

  /**
   * A made unit, without a charge as it is: its lines in `ink`, the inside in the colour of its player;
   * `light`: how much of the white of the last part is still on its shell.
   */
  whole(
    x: number,
    y: number,
    w: number,
    color: number,
    ink: number,
    alpha: number,
    light: number,
  ): void {
    const size = this.start(x, y, w, alpha);
    this.put('ground', groundSpec(size, false), 0xffffff, 1);
    this.spent('inside', size, color, 1, 0);
    this.put('rim', lineSpec('rim', size, 'ink'), mixColor(ink, RECRUIT.light, light), 1);
    this.put('band', lineSpec('band', size, 'ink'), ink, 1);
    this.put('strap', lineSpec('strap', size, 'ink'), ink, 1);
    this.parts.strap.rotation = 0;
  }

  /** The inside of a unit without a charge; `lift`: so much lighter, for a small one without colour. */
  private spent(
    of: 'lining' | 'inside',
    w: number,
    color: number,
    alpha: number,
    lift: number,
    x = 0,
    y = 0,
  ): void {
    const { ground, rule } = HELMET_ENGRAVED.spent;
    this.put(`${of}Ground`, insideSpec(w, 'ground'), shade(color, ground + lift), alpha, x, y);
    this.put(`${of}Rules`, insideSpec(w, 'rules'), shade(color, rule + lift), alpha, x, y);
  }
}
