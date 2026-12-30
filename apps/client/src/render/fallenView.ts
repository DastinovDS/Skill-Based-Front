/**
 * Draws the fallen of the fights (#1110, ui-style 91): a dim helmet with a small cross a lost unit, both
 * sides, where it was hit. They lie over the fog veil and under everything that lives or tells something:
 * units, names, orders, signs, the remembered enemies. One baked sprite each, from a pool; a frame is a
 * function of the clock of the stories (`lineTeller.ts`), which know only what the player saw.
 */
import { Container } from 'pixi.js';
import type { PlayerId } from '../protocol.gen.ts';
import type { BakedSprite, BakeSpec, SpriteCache } from './bake.ts';
import type { Point } from './camera.ts';
import { fallenSpec } from './bakedShapes.ts';
import { fallenAlpha, layApart } from './fallenLayout.ts';
import type { LinePlaces } from './linePlace.ts';
import type { Story } from './lineStory.ts';
import { ownerColor, type PlayerColours } from './style.ts';

export class FallenView {
  private readonly layer = new Container({ label: 'fallen', eventMode: 'none' });
  private readonly pool: BakedSprite[] = [];
  /** The look of each player's fallen, by player id. */
  private readonly specs: readonly [BakeSpec, BakeSpec];
  private used = 0;

  constructor(
    parent: Container,
    private readonly cache: SpriteCache,
    /** Where the line-ups stand (`LineView.places`), begun for this frame. */
    private readonly places: LinePlaces,
    me: PlayerId,
    colours: PlayerColours,
  ) {
    this.specs = [
      fallenSpec(me !== 0, ownerColor(colours, 0)),
      fallenSpec(me !== 1, ownerColor(colours, 1)),
    ];
    parent.addChild(this.layer);
  }

  destroy(): void {
    this.layer.destroy({ children: true });
  }

  /** One frame: `t` is the clock of the stories; `lying`: those with nothing else left (`LineTeller`). */
  update(stories: readonly Story[], lying: readonly Story[], t: number, reduced: boolean): void {
    const before = this.used;
    this.used = 0;
    for (const list of [lying, stories])
      for (const s of list) {
        const alpha = fallenAlpha(s, t, reduced);
        if (alpha > 0) this.draw(s, alpha);
      }
    for (let i = this.used; i < before; i++) {
      const sprite = this.pool[i];
      if (sprite !== undefined) sprite.visible = false;
    }
  }

  /** Where the fallen lie in the frame drawn last, world units: a sign beside them keeps clear. */
  spots(): Point[] {
    const z = this.places.zoom;
    return this.pool.slice(0, this.used).map(({ x, y }) => ({ x: x / z, y: y / z }));
  }

  private draw(s: Story, alpha: number): void {
    this.layer.scale.set(1 / this.places.zoom);
    const o = this.places.origin(s);
    const poses = layApart(s.fallen.map(({ unit, t }) => this.places.lostPose(s, unit, t)));
    s.fallen.forEach(({ unit }, i) => {
      const pose = poses[i];
      if (pose === undefined) return;
      const sprite = this.sprite();
      sprite.set(this.specs[unit.side]);
      sprite.position.set(o.x + pose.x, o.y + pose.y);
      sprite.scale.set((Math.sign(pose.face) || 1) * pose.s, pose.s);
      sprite.alpha = alpha;
      sprite.visible = true;
    });
  }

  private sprite(): BakedSprite {
    let sprite = this.pool[this.used];
    if (sprite === undefined) {
      sprite = this.layer.addChild(this.cache.sprite());
      this.pool.push(sprite);
    }
    this.used++;
    return sprite;
  }
}
