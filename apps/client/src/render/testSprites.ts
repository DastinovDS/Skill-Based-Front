import { Texture, TextureSource, type Container } from 'pixi.js';
import { BakedSprite, SpriteCache, type Baker } from './bake.ts';

/**
 * A baker for tests (no WebGL in jsdom): a texture of the size the real one would have, nothing drawn.
 * `textures` lists every texture made, in order (a test checks that they are all released).
 */
export function fakeBaker(): Baker & { textures: Texture[] } {
  const textures: Texture[] = [];
  return {
    textures,
    flat: true,
    generateTexture({ frame, resolution }) {
      const source = new TextureSource({
        width: frame.width,
        height: frame.height,
        resolution,
      });
      const texture = new Texture({ source });
      textures.push(texture);
      return texture;
    },
  };
}

/** A sprite cache that bakes nothing real: what the views need to be built in a test. */
export function testSprites(): SpriteCache {
  return new SpriteCache(fakeBaker());
}

/**
 * The numbers and the plates of the visible baked sprites under `item`, as they are written: the key of a
 * number starts with `number:<text>`, that of a figure on its plate with `figure:<text>`.
 */
export function bakedTexts(item: Container): string[] {
  if (!item.visible || item.alpha === 0) return [];
  const key = item instanceof BakedSprite ? (item.spec?.key ?? '') : '';
  const text = /^(?:number|figure):([^:]+):/.exec(key)?.[1];
  return [...(text === undefined ? [] : [text]), ...item.children.flatMap(bakedTexts)];
}
