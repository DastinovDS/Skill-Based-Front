import { Container, Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { MapFile } from '../protocol.gen.ts';
import { BakedSprite, SpriteCache } from './bake.ts';
import type { Bounce } from './bounceTurns.ts';
import { BounceView } from './bounceView.ts';
import type { Helm } from './lineStory.ts';
import type { Box } from './lineWait.ts';
import { playerColours } from './style.ts';
import { fakeBaker } from './testSprites.ts';

// A road of 300 between two cities; the helmet goes from the one at 0 to the one at 300.
const map = {
  nodes: [0, 300].map((x, id) => ({ id, x, y: 0 })),
  edges: [{ id: 0, a: 0, b: 1 }],
} as unknown as MapFile;
/** The edges of the two. */
const edges = [30, 20];
const helm = (): Helm => ({}) as Helm;

function stage() {
  const parent = new Container();
  const names = parent.addChild(new Container());
  const cache = new SpriteCache(fakeBaker());
  const spot = { x: 0, y: 0, width: 30, alpha: 1 };
  let crown: typeof spot | null = null;
  const boxes: Box[] = [];
  const view = new BounceView(
    parent,
    {
      map,
      helmSpot: () => crown,
      far: false,
      onRoad: () => spot,
      placeBoxes: (id) => ({ edge: edges[id] ?? 0, boxes: id === 0 ? boxes : [] }),
      placeRoom: (id) => ({ edge: edges[id] ?? 0, boxes: [] }),
    },
    cache,
    playerColours(0, null),
  );
  const bounce: Bounce = {
    fight: 'f',
    id: 'g',
    side: 0,
    t: 100,
    helm: helm(),
    road: 0,
    homeB: true,
    from: 900,
    left: 900,
  };
  /** One tick of the road is 1 % of it: at 100 it turns, at 190 it is home. */
  const show = (t: number, still = false, zoom = 1): void => {
    const left = 900 - (t - 100) * 10;
    spot.x = 300 * (1 - left / 1000);
    view.update([{ ...bounce, left }], t, zoom, 1, still);
  };
  const layer = parent.children[0] as Container;
  const sign = (): Container | undefined => layer.children[0];
  const parts = (): { baked: BakedSprite | undefined; drawn: Graphics | undefined } => ({
    baked: sign()?.children.find((c) => c instanceof BakedSprite && c.visible) as
      BakedSprite | undefined,
    drawn: sign()?.children.find((c) => c instanceof Graphics),
  });
  const alpha = (): number => (sign()?.visible === true ? (sign()?.alpha ?? 0) : 0);
  const hold = (at: Partial<typeof spot> | null): void => {
    crown = at === null ? null : { ...spot, ...at };
  };
  return { parent, names, cache, view, show, layer, sign, parts, alpha, hold, spot, bounce, boxes };
}

describe('BounceView', () => {
  it('lies under the names, grows once its helmet has left the city, and then is one sprite', () => {
    const { parent, names, show, parts, alpha, sign } = stage();
    expect(parent.children.indexOf(names)).toBe(1);
    for (let t = 100; t <= 101; t++) show(t);
    expect(alpha()).toBe(0);
    let t = 102;
    for (; alpha() === 0; t++) show(t);
    expect(parts().drawn).toBeDefined();
    expect(parts().baked).toBeUndefined();
    for (const end = t + 7; t < end; t++) show(t);
    expect(parts().drawn).toBeUndefined();
    expect(parts().baked).toBeDefined();
    expect(sign()?.rotation).toBe(0);
  });

  it('gets weaker with every tick once it is there and is gone before the city, without a jump', () => {
    const { show, alpha } = stage();
    const seen: number[] = [];
    for (let t = 100; t <= 190; t++) {
      show(t);
      seen.push(alpha());
    }
    const strong = seen.indexOf(Math.max(...seen));
    expect(seen[strong]).toBeGreaterThan(0.9);
    const rest = seen.slice(strong);
    rest.slice(1).forEach((a, i) => {
      const before = rest[i] ?? 0;
      if (before > 0) expect(a).toBeLessThan(before);
      expect(before - a).toBeLessThan(0.04);
    });
    expect(rest.at(-1)).toBe(0);
  });

  it('is as strong for who comes in the middle as for who has watched', () => {
    const watched = stage();
    for (let t = 100; t <= 140; t++) watched.show(t);
    const late = stage();
    late.show(140);
    expect(late.alpha()).toBe(watched.alpha());
    expect(late.alpha()).toBeGreaterThan(0);
    expect(late.parts().baked).toBeDefined();
  });

  it('stands at once with less motion and fades all the same', () => {
    const { show, parts, alpha } = stage();
    let t = 100;
    for (; alpha() === 0; t++) show(t, true);
    expect(parts().drawn).toBeUndefined();
    expect(parts().baked).toBeDefined();
    const first = alpha();
    show(t + 20, true);
    expect(alpha()).toBeLessThan(first);
  });

  it('goes with the helmet of the line-up while that stands for the group', () => {
    const { show, sign, hold } = stage();
    hold({ x: 104 });
    show(100);
    expect(sign()?.x).toBe(104);
    hold(null);
    show(140);
    expect(sign()?.x).toBe(150);
  });

  it('goes in 0.3 s when its helmet goes out of sight, at once after a jump', () => {
    const { view, show, alpha, layer } = stage();
    for (let t = 100; t <= 140; t++) show(t);
    const before = alpha();
    view.update([], 141.5, 1, 1, false);
    expect(alpha()).toBeCloseTo(before / 2);
    view.update([], 143, 1, 1, false);
    expect(layer.children).toHaveLength(0);
    show(140);
    view.update([], 120, 1, 1, false);
    expect(layer.children).toHaveLength(0);
  });

  it('shows one sign for two that walk over one another', () => {
    const { view, bounce, layer, spot } = stage();
    spot.x = 150;
    const left = { ...bounce, left: 500 };
    view.update([left, { ...left, id: 'h', helm: helm() }], 140, 1, 1, false);
    expect(layer.children.filter((c) => c.visible)).toHaveLength(1);
  });

  it('is out where a store or a laurel would lie under it, and comes back past it', () => {
    const { show, alpha, boxes } = stage();
    for (let t = 100; t <= 140; t++) show(t);
    boxes.push({ x0: 140, y0: -20, x1: 170, y1: 20 });
    show(141);
    expect(alpha()).toBe(0);
    boxes.length = 0;
    show(142);
    expect(alpha()).toBeGreaterThan(0);
  });

  it('bakes one look for the whole way and lets go of it', () => {
    const { view, show, cache } = stage();
    for (let t = 100; t <= 190; t += 0.5) show(t);
    expect(cache.baked).toBe(1);
    expect(cache.used).toBe(1);
    view.update([], 300, 1, 1, false);
    expect(cache.used).toBe(0);
    show(140);
    view.destroy();
    expect(cache.used).toBe(0);
  });
});
