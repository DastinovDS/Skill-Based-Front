import { Container, Graphics, GraphicsContext } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ridgeJson from '../../../../maps/ridge.json';
import type { MapFile } from '../protocol.gen.ts';
import { SpriteCache } from './bake.ts';
import { capitalLandOf } from './capitalLand.ts';
import { CapitalView, type CapitalFrame } from './capitalView.ts';
import { territoryOf } from './territory.ts';
import { fakeBaker } from './testSprites.ts';

const map = ridgeJson as unknown as MapFile;
const CAPITAL = map.nodes.find((n) => n.capital_of === 0)?.id ?? 0;
const city = map.nodes[CAPITAL] as { x: number; y: number };
const land = capitalLandOf(map, CAPITAL, territoryOf(map, null));

function stage() {
  const [under, over] = [new Container(), new Container()];
  const cache = new SpriteCache(fakeBaker());
  const makeLand = vi.fn(() => land);
  const view = new CapitalView(under, over, cache, 0x88aaff, makeLand);
  let now = 0;
  /** A frame 20 ms on; `at`: the point of the map in the middle of the screen of 1280 x 800. */
  const show = (over: Partial<CapitalFrame> = {}, at: { x: number; y: number } = city): void => {
    now += 20;
    const zoom = over.eye?.zoom ?? 1;
    view.update({
      danger: 'coming',
      now,
      frameMs: 20,
      jump: false,
      reduced: false,
      ways: [],
      guess: [],
      signs: [],
      places: [],
      eye: { x: 640 - at.x * zoom, y: 400 - at.y * zoom, zoom },
      screen: { x0: 0, y0: 48, x1: 1280, y1: 800 },
      hudScale: 1,
      resolution: 1,
      ...over,
    });
  };
  const shown = (label: string): boolean => {
    let node = under.getChildByLabel(label, true) ?? over.getChildByLabel(label, true);
    if (node === null) return false;
    for (; node !== null; node = node.parent) if (!node.visible) return false;
    return true;
  };
  return { under, over, cache, view, show, shown, makeLand };
}

afterEach(() => vi.restoreAllMocks());

describe('CapitalView (#1089)', () => {
  it('has nothing and costs nothing while the capital is safe', () => {
    const { show, shown, makeLand, view } = stage();
    show({ danger: 'none', jump: true });
    expect(makeLand).not.toHaveBeenCalled();
    expect(shown('capital-outline')).toBe(false);
    expect(view.bandBoxes).toEqual([]);
  });

  it('shows the outline with the seal in view, the band with the seal once the city is out of it', () => {
    const { show, shown, view } = stage();
    show({ jump: true });
    expect([shown('capital-outline'), shown('capital-band')]).toEqual([true, false]);
    expect(view.bandBoxes).toEqual([]);
    // The camera goes 1500 to the right: the band stands on the left edge.
    show({}, { x: city.x + 1500, y: city.y });
    expect(shown('capital-band')).toBe(true);
    const [seal, band] = view.bandBoxes;
    expect((seal?.y1 ?? 0) - (seal?.y0 ?? 0)).toBeGreaterThanOrEqual(44);
    expect(band?.x0).toBeLessThan(10);
    expect(band?.x1).toBeLessThan(60);
    // ui-style 92: a band of 380 px.
    expect((band?.y1 ?? 0) - (band?.y0 ?? 0)).toBeCloseTo(380, 0);
    show({ danger: 'none', now: 9000 });
    show({ danger: 'none', now: 9200 });
    expect([shown('capital-outline'), shown('capital-band'), view.bandBoxes]).toEqual([
      false,
      false,
      [],
    ]);
  });

  it('leaves the room between the two sides of a corner free', () => {
    const { show, view } = stage();
    show({ jump: true });
    // The capital lies past the left upper corner: the band goes round it.
    show({}, { x: city.x + 1500, y: city.y + 1000 });
    const [, ...sides] = view.bandBoxes;
    expect(sides).toHaveLength(2);
    for (const s of sides) expect(Math.min(s.x1 - s.x0, s.y1 - s.y0)).toBeLessThan(30);
  });

  it('draws nothing in a frame at rest: every step of the beat is drawn once', () => {
    const { show } = stage();
    show({ jump: true });
    // The sign has come (320 ms); from here on only the beat changes.
    for (let i = 0; i < 20; i++) show();
    const stroke = vi.spyOn(GraphicsContext.prototype, 'stroke');
    for (let i = 0; i < 100; i++) show();
    const once = stroke.mock.calls.length;
    for (let i = 0; i < 400; i++) show();
    expect(stroke.mock.calls.length).toBe(once);
  });

  it('bakes a bounded set of shapes over zooms, dangers and places', () => {
    const { show, cache } = stage();
    const bake = vi.spyOn(cache, 'sprite');
    show({ jump: true });
    for (const zoom of [0.5, 0.8, 1, 1.7])
      for (const danger of ['coming', 'fighting'] as const)
        for (const dx of [0, 900])
          show({ danger, eye: { x: 640 - (city.x + dx) * zoom, y: 400 - city.y * zoom, zoom } });
    // The disc and the two rings of the seal on the map and at the edge are made with the view.
    expect(bake).not.toHaveBeenCalled();
  });

  it('destroys everything it made', () => {
    const { show, view, under, over } = stage();
    show({ jump: true });
    show({ danger: 'fighting' }, { x: city.x + 1500, y: city.y });
    const contexts = new Set<GraphicsContext>();
    const walk = (c: Container): void => {
      if (c instanceof Graphics) contexts.add(c.context);
      c.children.forEach(walk);
    };
    walk(under);
    walk(over);
    const destroyed = vi.spyOn(GraphicsContext.prototype, 'destroy');
    view.destroy();
    expect([under.children.length, over.children.length]).toEqual([0, 0]);
    const gone = new Set(destroyed.mock.contexts as unknown as GraphicsContext[]);
    for (const context of contexts) expect(gone.has(context)).toBe(true);
  });
});
