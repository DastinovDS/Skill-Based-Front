import { Container, FillGradient, Rectangle, Sprite, Texture } from 'pixi.js';
import { shadeEnds } from './shading.ts';
import { SOFT } from './softness.ts';

/**
 * What a baked shape is: a `key` that tells it apart from every other (look, size, owner, state:
 * the same key is the same texture), the `box` of the sprite around the origin of the shape in world
 * units, and `draw`, which puts the shape into a scratch container (only called when the key is
 * not in the cache yet). The origin of the drawing is the position of the sprite.
 */
export interface BakeSpec {
  readonly key: string;
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /**
   * Texture pixels per pixel of the cache's own density, 1 when left out. A small text asks for 2: it
   * mostly stands between two pixels of the screen, and at 1 it would lose half of its contrast there.
   */
  readonly density?: number;
  draw(into: Container, tools: BakeTools): void;
}

/** What `draw` may use besides Graphics. */
export interface BakeTools {
  /** The gradient of a colour (BL1: lighter at the top, darker at the bottom), made once and kept by the cache. */
  gradient(color: number): FillGradient | number;
  /** A vertical gradient from `top` to `bottom` (a plate of its own shade), made once and kept by the cache. */
  ramp(top: number, bottom: number): FillGradient | number;
  /**
   * A line `width` world units wide, at least one texture pixel at the resolution of the bake (an
   * Engraved hairline never thinner than a device pixel, ui-style 53): a texture is baked anew when
   * the resolution changes, so the floor follows the zoom.
   */
  hair(width: number): number;
  /** The density a text of a shape with this `density` needs (`Text.resolution`). */
  textResolution(density: number): number;
}

/** What turns a scratch container into a texture: `renderer.generateTexture` (a fake one in tests). */
export interface Baker {
  /** No canvas to make gradients with (a test in jsdom): fills are flat, in the colour of the top. */
  readonly flat?: boolean;
  generateTexture(options: {
    target: Container;
    frame: Rectangle;
    resolution: number;
    antialias: boolean;
  }): Texture;
}

const textureBytes = (texture: Texture): number =>
  Math.ceil(texture.source.pixelWidth) * Math.ceil(texture.source.pixelHeight) * 4;

interface Entry {
  texture: Texture;
  /** Sprites showing this texture now. */
  users: number;
}

/** Textures kept beyond this many (or this many bytes) are dropped, the ones nobody shows first. */
export const MAX_BAKED = 384;
export const MAX_BAKED_BYTES = 64 * 1024 * 1024;

/**
 * Shapes of the map baked into textures (BL1, #347): a city, a token, a plate costs one sprite
 * instead of its vector geometry, and carries a gradient and a soft shadow that vectors cannot
 * draw cheaply. A texture is made once per key by `renderer.generateTexture`, shared by every
 * sprite with that key and released here: `destroy()` frees them all (AGENTS.md 7.2). The cache
 * lives as long as the Application, not the scene: a scene that goes lets go of its sprites and the
 * textures stay for the next one (destroying a texture a frame may still have bound makes PixiJS warn).
 *
 * The number of keys is bounded by the looks themselves (kinds, radii, capacity classes, sides),
 * not by the match; on top of that textures nobody shows are dropped past `MAX_BAKED`. A texture is
 * baked at `resolution` texture pixels per world unit (the zoom of the camera, rounded up to a
 * power of two like the text); `setResolution` re-bakes what is on the map when it changes.
 */
export class SpriteCache implements BakeTools {
  private readonly gradients = new Map<number, FillGradient>();
  private readonly ramps = new Map<string, FillGradient>();
  private readonly entries = new Map<string, Entry>();
  private readonly sprites = new Set<BakedSprite>();
  private current = 1;
  /**
   * Textures let go this frame and the last: a sprite batched in a frame still being drawn must not
   * lose its texture, so a texture is destroyed one `endFrame` after it was dropped.
   */
  private retired: Texture[] = [];
  private dying: Texture[] = [];
  /** Textures made since the start (a test and the performance check read it). */
  baked = 0;

  constructor(private readonly baker: Baker) {}

  get resolution(): number {
    return this.current;
  }

  /** The number of textures held now. */
  get size(): number {
    return this.entries.size;
  }

  /** The number of textures some sprite shows now (the rest are kept for the next time). */
  get used(): number {
    let sum = 0;
    for (const { users } of this.entries.values()) if (users > 0) sum++;
    return sum;
  }

  /** Texture memory held now, in bytes (RGBA). */
  get bytes(): number {
    let sum = 0;
    for (const { texture } of this.entries.values()) sum += textureBytes(texture);
    return sum;
  }

  /** A sprite that shows baked shapes (put it into a container; `destroy()` also lets go of its texture). */
  sprite(spec: BakeSpec | null = null): BakedSprite {
    const sprite = new BakedSprite(this);
    if (spec !== null) sprite.set(spec);
    return sprite;
  }

  /** The pixel density of the textures; the sprites on the map get the new ones at once. */
  setResolution(resolution: number): void {
    if (resolution === this.current || resolution <= 0) return;
    this.current = resolution;
    const keep = new Map<BakedSprite, BakeSpec>();
    for (const sprite of this.sprites) {
      const spec = sprite.spec;
      if (spec !== null) keep.set(sprite, spec);
    }
    for (const sprite of keep.keys()) sprite.release();
    this.dropAll();
    for (const [sprite, spec] of keep) sprite.set(spec);
  }

  /** Called once per frame (after the views have updated): destroys what was dropped a frame ago. */
  endFrame(): void {
    for (const texture of this.dying) texture.destroy(true);
    this.dying = this.retired;
    this.retired = [];
  }

  /** Releases every texture and gradient (when the Application is gone). */
  destroy(): void {
    for (const sprite of [...this.sprites]) sprite.release();
    this.sprites.clear();
    this.dropAll();
    for (const texture of [...this.dying, ...this.retired]) texture.destroy(true);
    this.dying = [];
    this.retired = [];
    for (const fill of this.gradients.values()) fill.destroy();
    this.gradients.clear();
    for (const fill of this.ramps.values()) fill.destroy();
    this.ramps.clear();
  }

  /** @internal Takes a texture for `spec` (baked now if it is new) and counts a user of it. */
  acquire(spec: BakeSpec): Texture {
    let entry = this.entries.get(spec.key);
    if (entry === undefined) {
      entry = { texture: this.bake(spec), users: 0 };
      this.entries.set(spec.key, entry);
      this.trim();
    } else {
      // Most recently used last: the map keeps the order of insertion.
      this.entries.delete(spec.key);
      this.entries.set(spec.key, entry);
    }
    entry.users++;
    return entry.texture;
  }

  /** @internal */
  letGo(key: string): void {
    const entry = this.entries.get(key);
    if (entry !== undefined && entry.users > 0) entry.users--;
  }

  /** @internal */
  register(sprite: BakedSprite, on: boolean): void {
    if (on) this.sprites.add(sprite);
    else this.sprites.delete(sprite);
  }

  hair(width: number): number {
    return Math.max(width, SOFT.weight / Math.max(1e-6, this.current));
  }

  textResolution(density: number): number {
    return this.current * density;
  }

  gradient(color: number): FillGradient | number {
    if (this.baker.flat === true) return shadeEnds(color).top;
    let fill = this.gradients.get(color);
    if (fill === undefined) {
      const { top, bottom } = shadeEnds(color);
      fill = verticalGradient(top, bottom);
      this.gradients.set(color, fill);
    }
    return fill;
  }

  ramp(top: number, bottom: number): FillGradient | number {
    if (this.baker.flat === true) return top;
    const key = `${String(top)}:${String(bottom)}`;
    let fill = this.ramps.get(key);
    if (fill === undefined) {
      fill = verticalGradient(top, bottom);
      this.ramps.set(key, fill);
    }
    return fill;
  }

  private bake(spec: BakeSpec): Texture {
    const scratch = new Container();
    spec.draw(scratch, this);
    const { x, y, width, height } = spec.box;
    const texture = this.baker.generateTexture({
      target: scratch,
      frame: new Rectangle(x, y, width, height),
      resolution: this.current * (spec.density ?? 1),
      antialias: true,
    });
    scratch.destroy({ children: true });
    this.baked++;
    return texture;
  }

  /** Drops the textures nobody shows, the oldest first, until the cache is within its bounds. */
  private trim(): void {
    let bytes = this.bytes;
    if (this.entries.size <= MAX_BAKED && bytes <= MAX_BAKED_BYTES) return;
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= MAX_BAKED && bytes <= MAX_BAKED_BYTES) return;
      if (entry.users > 0) continue;
      bytes -= textureBytes(entry.texture);
      this.retired.push(entry.texture);
      this.entries.delete(key);
    }
  }

  private dropAll(): void {
    for (const { texture } of this.entries.values()) this.retired.push(texture);
    this.entries.clear();
  }
}

/** A linear gradient down a shape's own box, `top` to `bottom`. */
function verticalGradient(top: number, bottom: number): FillGradient {
  return new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: [
      { offset: 0, color: top },
      { offset: 1, color: bottom },
    ],
    textureSpace: 'local',
  });
}

/**
 * A sprite showing one baked shape; `set` swaps the shape (a no-op for the same key). The sprite is
 * positioned at the origin of the shape. Destroying it lets go of the texture, which stays in the
 * cache for the next sprite with the same key.
 */
export class BakedSprite extends Sprite {
  spec: BakeSpec | null = null;
  /** The cached texture of `spec`; the sprite may show only a part of it (`cropBottom`). */
  private full: Texture | null = null;
  /** World units of the box shown from its bottom up; `null`: the whole box. */
  private crop: number | null = null;
  /** The sprite's own view of the bottom of `full`: the same pixels, a smaller frame. */
  private part: Texture | null = null;

  constructor(private readonly cache: SpriteCache) {
    super();
    cache.register(this, true);
  }

  /** Shows `spec` (`null`: nothing; the caller hides the sprite: its `visible` is not touched here). */
  set(spec: BakeSpec | null): void {
    if (spec === null) {
      this.release();
      return;
    }
    if (this.spec?.key === spec.key && this.full !== null && !this.full.destroyed) return;
    // Take the new texture before letting go of the old one: the same key twice must not drop it.
    const texture = this.cache.acquire(spec);
    this.release();
    this.spec = spec;
    this.full = texture;
    this.show();
  }

  /**
   * Shows only the bottom `height` world units of the box: a level that fills from the bottom (the
   * charge of a helmet, #784). The frame of a view of the cached texture shrinks, so no texture is
   * made per frame and nothing is masked. `null` shows the whole box again.
   */
  cropBottom(height: number | null): void {
    if (height === this.crop) return;
    this.crop = height;
    this.show();
  }

  private show(): void {
    const full = this.full;
    const spec = this.spec;
    if (full === null || spec === null) return;
    const { x, y, width, height } = spec.box;
    if (this.crop === null || this.crop >= height) {
      this.texture = full;
      this.anchor.set(-x / width, -y / height);
      return;
    }
    const shown = Math.max(this.crop, 0.01);
    const frame = full.frame;
    const rows = (frame.height * shown) / height;
    if (this.part === null || this.part.source !== full.source) {
      this.part?.destroy(false);
      this.part = new Texture({
        source: full.source,
        frame: new Rectangle(frame.x, frame.y + frame.height - rows, frame.width, rows),
        dynamic: true,
      });
    } else {
      this.part.frame.x = frame.x;
      this.part.frame.y = frame.y + frame.height - rows;
      this.part.frame.width = frame.width;
      this.part.frame.height = rows;
      this.part.update();
    }
    this.texture = this.part;
    // The origin of the shape stays put: the strip shown starts `shown` above the bottom of the box.
    this.anchor.set(-x / width, (shown - y - height) / shown);
  }

  /** Lets go of the texture (it stays cached). */
  release(): void {
    if (this.spec !== null) this.cache.letGo(this.spec.key);
    this.spec = null;
    this.full = null;
  }

  override destroy(options?: Parameters<Sprite['destroy']>[0]): void {
    this.release();
    this.cache.register(this, false);
    const part = this.part;
    this.part = null;
    // A Sprite leaves its texture alone unless asked: the cache owns it, so it is never asked.
    super.destroy(options);
    // The view of a part is the sprite's own; its source is the cache's and stays.
    part?.destroy(false);
  }
}
